import {workforceReady} from "../masters";
import {costs} from "./costs";
import { schedule } from "./schedule";
import { planning } from "./planning";
import express, { Request, Response, Router } from "express";
import { PrismaClient, Prisma, Proposal } from "@prisma/client";
import { createHash } from "node:crypto";
import { z } from "zod";
import { allocateNumber, settings } from "../documents/config";
import { pdf } from "../documents/render";
import {
  defaults,
  configuration,
  Config,
  proposal,
  Data,
  analyze,
  routeFor,
  Problem,
  check,
} from "./business";
import { render, Snapshot, investment, workbook } from "./reports";
type Tx = Prisma.TransactionClient;
const uuid = z.string().uuid(),
  version = z.number().int().positive();
const json = (v: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(v));
const today = () => new Date().toISOString().slice(0, 10);
const checksum = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const excel = (res: Response, b: Buffer) =>
  res
    .attachment("Projects.xlsx")
    .type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    .send(b);
const actions = z.enum(["submit", "withdraw", "approve", "reject", "return", "convert"]);
const filters = z.object({
  q: z.string().max(100).optional(),
  department: z.string().optional(),
  type: z.string().optional(),
  status: z.string().optional(),
  manager: uuid.optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  sort: z.enum(["name", "createdAt", "status"]).default("createdAt"),
  direction: z.enum(["asc", "desc"]).default("desc"),
  inbox: z.literal("1").optional(),
  export: z.literal("1").optional(),
});
async function resolveStages(
  tx: Tx,
  companyId: string,
  ids: string[],
  separate: boolean,
  excluded: Set<string>,
) {
  const stages: Snapshot["stages"] = [];
  const eligible: string[][] = [];
  for (const roleId of ids) {
    const r = await tx.role.findFirst({
      where: { companyId, id: roleId, isActive: true },
      select: { name: true },
    });
    check(r, "Approval role is inactive.");
    stages.push({ id: roleId, name: r.name });
    const candidates = await tx.user.findMany({
      where: {
        companyId,
        isActive: true,
        roles: { some: { companyId, roleId } },
        AND: ["view", "finance", "approve"].map((a) => ({
          roles: {
            some: {
              companyId,
              role: {
                isActive: true,
                companyId,
                permissions: {
                  some: { companyId, permission: { module: "Projects", action: a, companyId } },
                },
              },
            },
          },
        })),
      },
      select: { id: true },
    });
    eligible.push(candidates.map((u) => u.id).filter((uid) => !separate || !excluded.has(uid)));
  }
  const assigned = new Map<string, number>();
  function match(index: number, seen: Set<string>): boolean {
    for (const uid of eligible[index]) {
      if (seen.has(uid)) continue;
      seen.add(uid);
      const last = assigned.get(uid);
      if (last === undefined || match(last, seen)) {
        assigned.set(uid, index);
        return true;
      }
    }
    return false;
  }
  check(
    eligible.every((ids, i) => (separate ? match(i, new Set()) : ids.length > 0)),
    "No eligible approver for every required stage. Check role assignments and separation of duties.",
  );
  return stages;
}
export function projects(db: PrismaClient) {
  const router = Router();
  function api(
    fn: (req: Request, res: Response, ctx: Awaited<ReturnType<typeof context>>) => Promise<unknown>,
  ) {
    return async (req: Request, res: Response) => {
      try {
        res.set("Cache-Control", "private, no-store");
        const ctx = await context(req);
        ctx.need("view");
        await fn(req, res, ctx);
      } catch (e) {
        if (e instanceof Problem) return res.status(e.status).json({ error: e.message });
        if (e instanceof z.ZodError)
          return res.status(400).json({ error: e.issues[0].path.join(".") + " " + e.issues[0].message });
        if (e instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034", "P2025"].includes(e.code))
          return res.status(409).json({ error: "This record changed. Reload before continuing." });
        console.error(
          "Project service",
          e instanceof Prisma.PrismaClientKnownRequestError ? e.code : e instanceof Error ? e.name : "Error",
        );
        res.status(503).json({ error: "Project request could not finish. Reload and retry." });
      }
    };
  }
  async function context(req: Request) {
    const { companyId, userId, permissions } = req.smartbizAuth!;
    const can = (a: string) => permissions.has("Projects:" + a);
    const need = (a: string) => check(can(a), "Project " + a + " permission required.", 403);
    const user = await db.user.findFirstOrThrow({
      where: { companyId, id: userId, isActive: true },
      select: {
        fullName: true,
        roles: { where: { companyId, role: { companyId, isActive: true } }, select: { roleId: true } },
      },
    });
    const roles = ["approve", "reject", "return"].some(can) ? user.roles.map((r) => r.roleId) : [];
    const access: Prisma.ProposalWhereInput = {
      companyId,
      ...(can("all")
        ? {}
        : {
            OR: [
              { owner: userId },
              { manager: userId },
              { sponsor: userId },
              { currentRole: { in: roles } },
              { history: { some: { actor: userId, companyId } } },
            ],
          }),
    };
    const projectAccess: Prisma.ProjectWhereInput = {
      companyId,
      ...(can("all") ? {} : { members: { some: { companyId, userId } } }),
    };
    const audit = (tx: Tx, action: string, entityId?: string, details?: Prisma.InputJsonObject) =>
      tx.auditLog.create({
        data: {
          companyId,
          actorUserId: userId,
          entityType: "Project",
          entityId,
          details,
          action: "project." + action,
        },
      });
    async function config(tx: Tx) {
      const row = await tx.projectConfig.findFirst({ where: { companyId }, orderBy: { version: "desc" } });
      return { version: row?.version ?? 0, data: row ? configuration.parse(row.data) : defaults };
    }
    async function get(tx: Tx, raw: unknown, lock = false) {
      need("finance");
      const id = uuid.parse(raw);
      if (lock)
        await tx.$queryRaw`SELECT id FROM project_proposals WHERE company_id=${companyId}::uuid AND id=${id}::uuid FOR UPDATE`;
      const row = await tx.proposal.findFirst({ where: { ...access, id } });
      check(row, "Proposal unavailable.", 404);
      if (lock)
        check(version.parse(req.body.version) === row.version, "Record changed. Reload and try again.", 409);
      return row;
    }
    const files = (tx: Tx, id: string, revision: number) =>
      tx.proposalFile.findMany({
        where: { companyId, proposalId: id, revision: { lte: revision } },
        select: { id: true, name: true, revision: true },
        orderBy: { createdAt: "asc" },
      });
    const history = (tx: Tx, id: string, revision?: number) =>
      tx.projectDecision.findMany({
        where: { companyId, proposalId: id, revision },
        orderBy: { version: "asc" },
      });
    async function snapshot(tx: Tx, row: Proposal, revision = row.revision): Promise<Snapshot> {
      const prior = await tx.proposalRevision.findFirst({
        where: { companyId, proposalId: row.id, revision },
      });
      if (prior) return prior.snapshot as unknown as Snapshot;
      check(revision === row.revision && row.status === "Draft", "Revision unavailable.", 404);
      const d = proposal.parse(row.data),
        org = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
      const { version, data: c } = await config(tx);
      const names: Record<string, string> = {};
      for (const u of await tx.user.findMany({
        where: { companyId, id: { in: [row.owner, d.manager, d.sponsor].filter(Boolean) } },
        select: { fullName: true, id: true },
      }))
        names[u.id] = u.fullName;
      if (d.customer)
        names[d.customer] = (
          await tx.customer.findFirstOrThrow({ where: { companyId, id: d.customer } })
        ).name;
      const brand = await settings(tx, companyId, "PO");
      return {
        names,
        requester: names[row.owner],
        company: org.legalName || org.name,
        address: org.address || "",
        currency: org.currencyCode.trim(),
        date: today(),
        logo: brand.config.logo,
        footer: c.footer,
        header: c.header,
        number: row.number,
        revision,
        configVersion: version,
        data: d,
        analysis: analyze(d),
        stages: [],
        separate: true,
        files: (await files(tx, row.id, revision)).map((f) => f.name),
      };
    }
    return {
      can,
      need,
      companyId,
      userId,
      user,
      roles,
      access,
      projectAccess,
      audit,
      config,
      get,
      files,
      history,
      snapshot,
    };
  }
  router.get(
    "/notifications",
    api(async (req, res, { roles, companyId, userId, can }) => {
      if (!can("finance") || !roles.length) return res.json([]);
      const pending = await db.proposal.findMany({
        where: { companyId, currentRole: { in: roles } },
        select: {
          id: true,
          number: true,
          revision: true,
          owner: true,
          history: { select: { revision: true, actor: true } },
        },
        orderBy: { updatedAt: "asc" },
        take: 50,
      });
      const items = [];
      for (const row of pending) {
        if (
          row.owner === userId ||
          row.history.some((h) => h.revision === row.revision && h.actor === userId)
        ) {
          const revision = await db.proposalRevision.findFirst({
            where: { companyId, proposalId: row.id, revision: row.revision },
          });
          if ((revision?.snapshot as unknown as Snapshot)?.separate) continue;
        }
        items.push({ kind: "Project approval", id: row.id, number: row.number });
        if (items.length === 5) break;
      }
      res.json(items);
    }),
  );
  router.get(
    "/options",
    api(async (req, res, { companyId, userId, config, can }) => {
      const { data, version } = await config(db);
      const setup = can("configure");
      const users = await db.user.findMany({
        where: { companyId, isActive: true },
        select: { id: true, fullName: true },
        orderBy: { fullName: "asc" },
      });
      const roles = setup
        ? await db.role.findMany({ where: { companyId, isActive: true }, select: { id: true, name: true } })
        : [];
      const customers = can("finance")
        ? await db.customer.findMany({
            where: { companyId, isActive: true },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
          })
        : [];
      const org = await db.company.findUniqueOrThrow({
        where: { id: companyId },
        select: { currencyCode: true },
      });
      res.json({
        userId,
        users,
        roles,
        customers,
        currency: org.currencyCode,
        version,
        data: { ...data, rules: setup ? data.rules : [] },
      });
    }),
  );
  router.put(
    "/configuration",
    api(async (req, res, { companyId, userId, need, audit }) => {
      need("configure");
      const c = configuration.parse(req.body.data),
        v = z.number().int().nonnegative().parse(req.body.version);
      for (const rule of c.rules) {
        check(!rule.type || c.types.includes(rule.type), "Unknown project type.");
        check(!rule.department || c.departments.includes(rule.department), "Unknown department.");
        check(!rule.max || new Prisma.Decimal(rule.max).gte(rule.min || 0), "Check the amount range.");
        const ids = [...new Set(rule.roles)];
        check(
          (await db.role.count({ where: { companyId, isActive: true, id: { in: ids } } })) === ids.length,
          "Choose active company roles.",
        );
      }
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM companies WHERE id=${companyId}::uuid FOR UPDATE`;
        if(await workforceReady(tx)){
          const assigned=await tx.employee.findFirst({where:{companyId,department:{notIn:c.departments}},select:{id:true}});
          check(!assigned,"Reassign employees before removing their department.",409);
        }
        const old = await tx.projectConfig.findFirst({ where: { companyId }, orderBy: { version: "desc" } });
        check((old?.version ?? 0) === v, "Configuration changed. Reload settings.", 409);
        await tx.projectConfig.create({ data: { companyId, version: v + 1, data: json(c), actor: userId } });
        await audit(tx, "configure", undefined, { version: v + 1 });
      });
      res.json({ version: v + 1 });
    }),
  );
  router.post(
    "/analysis",
    api(async (req, res, { need }) => {
      need("finance");
      res.json(analyze(proposal.parse(req.body)));
    }),
  );
  router.get(
    ["/dashboard", "/proposals", "/master"],
    api(async (req, res, ctx) => {
      const { access, projectAccess, can, need, roles, audit, companyId } = ctx;
      const f = filters.parse(req.query);
      const common = {
        type: f.type,
        department: f.department,
        manager: f.manager,
        status: f.status,
        createdAt: {
          gte: f.from ? new Date(f.from) : undefined,
          lt: f.to ? new Date(Date.parse(f.to) + 86400000) : undefined,
        },
      };
      const where: Prisma.ProjectWhereInput = {
        ...projectAccess,
        ...common,
        ...(f.q
          ? {
              AND: [
                {
                  OR: [
                    { name: { contains: f.q, mode: "insensitive" } },
                    { code: { contains: f.q, mode: "insensitive" } },
                  ],
                },
              ],
            }
          : {}),
      };
      const proposed: Prisma.ProposalWhereInput = {
        ...access,
        ...common,
        AND: [
          ...(f.inbox ? [{ currentRole: { in: roles } }] : []),
          ...(f.q
            ? [
                {
                  OR: [
                    { name: { contains: f.q, mode: "insensitive" as const } },
                    { number: { contains: f.q, mode: "insensitive" as const } },
                  ],
                },
              ]
            : []),
        ],
      };
      if (req.path === "/dashboard") {
        const groups = await db.project.groupBy({ by: ["status"], where, _count: true });
        const pending = can("finance")
          ? await db.proposal.count({ where: { ...proposed, status: { in: ["Submitted", "Under Review"] } } })
          : 0;
        const inbox = can("finance")
          ? await db.proposal.count({ where: { ...proposed, currentRole: { in: roles } } })
          : 0;
        const funds = can("finance")
          ? await db.project.groupBy({ by: ["currency"], where, _sum: { investment: true } })
          : [];
        const overdue = await db.project.count({
          where: {
            AND: [
              where,
              { status: { in: ["Active", "Planned", "On Hold"] }, plannedEnd: { lt: new Date(today()) } },
            ],
          },
        });
        const upcoming = await db.project.findMany({
          where: { AND: [where, { status: "Planned", plannedStart: { gte: new Date(today()) } }] },
          select: { name: true, plannedStart: true, code: true },
          orderBy: { plannedStart: "asc" },
          take: 5,
        });
        const portfolio=await db.project.findMany({where,select:{id:true,currency:true,status:true}});
        const ids=portfolio.map(p=>p.id);
        const live=portfolio.filter(p=>["Planned","Active","On Hold"].includes(p.status)).map(p=>p.id);
        const overdueMilestones=await db.projectMilestone.count({where:{companyId,projectId:{in:live},
          status:{in:["Open","Awaiting approval"]},target:{lt:new Date(today())}}});
        const costs=can("finance")&&req.smartbizAuth!.permissions.has("ProjectCosts:view")
          ?await db.projectCost.groupBy({by:["currency"],where:{companyId,projectId:{in:ids}},_sum:{actual:true,commitment:true}}):[];
        const budgets=can("finance")&&ids.length?await db.$queryRaw`
          WITH latest AS (
            SELECT DISTINCT ON (project_id) project_id,(snapshot->>'total')::numeric AS amount
            FROM project_plan_versions WHERE company_id=${companyId}::uuid AND project_id IN (${Prisma.join(ids.map(id=>Prisma.sql`${id}::uuid`))})
            AND kind='Budget' AND status='Approved' ORDER BY project_id,version DESC
          )
          SELECT p.currency,sum(l.amount)::text AS total FROM latest l JOIN projects p ON p.id=l.project_id
          WHERE p.company_id=${companyId}::uuid GROUP BY p.currency`: [];
        // Use the same weighted progress as Planning, restricted to the filtered portfolio.
        const nearest=await db.project.findMany({
          where:{AND:[where,{status:{in:["Active","Planned","On Hold"]}}]},
          select:{id:true,code:true,name:true,plannedEnd:true},orderBy:[{plannedEnd:"asc"},{id:"asc"}],take:5
        });
        const progress=await Promise.all(nearest.map(async project=>{
          const plan=await schedule(db,{companyId,projectId:project.id},false);
          return {...project,completion:plan.tasks.length?plan.completion:null};
        }));
        return res.json({ groups, pending, inbox, funds, overdue, upcoming,overdueMilestones,costs,budgets,progress });
      }
      const listing = req.path === "/proposals";
      if (listing) need("finance");
      const total = listing
        ? await db.proposal.count({ where: proposed })
        : await db.project.count({ where });
      if (f.export) {
        need("export");
        check(total <= 5000, "Narrow the filters to 5,000 records or fewer.");
      }
      const paging = {
        take: f.export ? 5000 : 20,
        skip: f.export ? 0 : (f.page - 1) * 20,
        orderBy: [{ [f.sort]: f.direction }, { id: "asc" as const }],
      };
      const columns = {
        id: true,
        name: true,
        department: true,
        type: true,
        status: true,
        manager: true,
        createdAt: true,
      };
      const rows = listing
        ? await db.proposal.findMany({
            where: proposed,
            ...paging,
            select: { ...columns, number: true, revision: true, amount: true },
          })
        : await db.project.findMany({
            where,
            ...paging,
            select: {
              ...columns,
              code: true,
              investment: can("finance"),
              currency: true,
              plannedStart: true,
              plannedEnd: true,
            },
          });
      if (f.export) {
        const keys = Object.keys(rows[0] ?? columns);
        await audit(db, "export", undefined, { total });
        return excel(
          res,
          await workbook({
            Portfolio: [
              keys,
              ...rows.map((r) => keys.map((k) => String((r as Record<string, unknown>)[k] ?? ""))),
            ],
          }),
        );
      }
      res.json({ rows, total });
    }),
  );
  router.post("/proposals", api(save));
  router.put("/proposals/:id", api(save));
  async function save(req: Request, res: Response, ctx: Awaited<ReturnType<typeof context>>) {
    const { companyId, userId, need, can, config, audit, get } = ctx;
    need("finance");
    need(req.params.id ? "edit" : "create");
    const d = proposal.parse(req.body.data),
      amount = analyze(d).total;
    check(d.name && d.date, "Enter a project name and proposal date.");
    const saved = await db.$transaction(async (tx) => {
      const row = req.params.id ? await get(tx, req.params.id, true) : null;
      if (row)
        check(
          (row.owner === userId || can("all")) && ["Draft", "Returned"].includes(row.status),
          "This proposal cannot be edited.",
          403,
        );
      const ids = [...new Set([d.manager, d.sponsor].filter(Boolean))];
      check(
        (await tx.user.count({ where: { companyId, isActive: true, id: { in: ids } } })) === ids.length,
        "Choose active company users.",
      );
      if (d.customer)
        check(
          await tx.customer.findFirst({ where: { companyId, id: d.customer, isActive: true } }),
          "Invalid customer.",
        );
      const fields = {
        name: d.name,
        department: d.department,
        type: d.type,
        amount,
        manager: d.manager || null,
        sponsor: d.sponsor || null,
        customer: d.customer || null,
        data: json(d),
      };
      const result = row
        ? await tx.proposal.update({
            where: { id: row.id, companyId },
            data: {
              ...fields,
              status: "Draft",
              revision: row.revision + Number(row.status === "Returned"),
              stage: 0,
              version: { increment: 1 },
            },
          })
        : await tx.proposal.create({
            data: {
              ...fields,
              companyId,
              owner: userId,
              number: await allocateNumber(tx, companyId, "PPR", d.date, (await config(tx)).data.proposal),
            },
          });
      await audit(tx, "draft", result.id, { version: result.version });
      return result;
    });
    res.json(saved);
  }
  router.get(
    "/proposals/:id",
    api(async (req, res, ctx) => {
      const row = await ctx.get(db, req.params.id);
      const history = await ctx.history(db, row.id);
      const project = await db.project.findFirst({
        where: { ...ctx.projectAccess, proposalId: row.id },
        select: { id: true, code: true },
      });
      const editable = row.owner === ctx.userId || ctx.can("all");
      const snap = await ctx.snapshot(db, row);
      const decision =
        !!row.currentRole &&
        ctx.roles.includes(row.currentRole) &&
        (!snap.separate ||
          (row.owner !== ctx.userId &&
            !history.some(
              (h) =>
                h.revision === row.revision &&
                h.actor === ctx.userId &&
                ["submit", "approve"].includes(h.action),
            )));
      res.json({
        ...row,
        history,
        project,
        editable,
        decision,
        route: snap.stages,
        files: await ctx.files(db, row.id, row.revision),
        analysis: snap.analysis,
      });
    }),
  );
  router.post(
    "/proposals/:id/actions/:action",
    api(async (req, res, ctx) => {
      const { companyId, userId, user, roles, get, audit, need, can, config, history, snapshot } = ctx;
      const action = actions.parse(req.params.action);
      need(action);
      const comment = z.string().trim().max(1500).default("").parse(req.body.comment);
      if (action === "reject" || action === "return") check(comment, "Enter a reason for the decision.");
      const result = await db.$transaction(
        async (tx) => {
          const row = await get(tx, req.params.id, true);
          const { id: proposalId, revision } = row;
          const hist = await history(tx, proposalId, revision);
          const snap = await snapshot(tx, row);
          const d = snap.data;
          const { data: c } = await config(tx);
          const own = row.owner === userId || can("all");
          let stage = row.stage,
            status = row.status,
            currentRole: string | null = null;
          let label = snap.stages[stage]?.name ?? "Request";
          if (action === "convert") {
            check(
              !(await tx.project.findFirst({ where: { companyId, proposalId } })),
              "Already converted.",
              409,
            );
            check(status === "Approved", "An approved proposal is required.", 409);
            const members = [...new Set([row.owner, userId, d.manager, d.sponsor])];
            const project = await tx.project.create({
              data: {
                companyId,
                proposalId,
                code: await allocateNumber(tx, companyId, "PRJ", today(), c.project),
                name: d.name,
                type: d.type,
                department: d.department,
                manager: d.manager,
                sponsor: d.sponsor,
                customer: d.customer || null,
                plannedStart: new Date(d.start),
                plannedEnd: new Date(d.end),
                investment: row.amount,
                currency: snap.currency,
              },
            });
            await tx.projectMember.createMany({
              data: members.map((id) => ({ companyId, projectId: project.id, userId: id })),
            });
            await audit(tx, "convert", project.id, { proposalId, revision });
            return { projectId: project.id };
          }
          if (action === "submit") {
            check(own && status === "Draft", "Only an editable draft can be submitted.", 403);
            const rule = routeFor(d, c);
            check(
              (await tx.user.count({
                where: { companyId, isActive: true, id: { in: [d.manager, d.sponsor] } },
              })) === new Set([d.manager, d.sponsor]).size,
              "Select active manager and sponsor.",
            );
            snap.separate = rule.separate;
            snap.stages = await resolveStages(
              tx,
              companyId,
              rule.roles,
              rule.separate,
              new Set([row.owner, userId]),
            );
            await tx.proposalRevision.create({
              data: { companyId, proposalId, revision, snapshot: json(snap) },
            });
            stage = 0;
            status = "Submitted";
            currentRole = rule.roles[0];
            label = "Submission";
          } else {
            check(["Submitted", "Under Review"].includes(status), "This approval is no longer pending.", 409);
            if (action === "withdraw") {
              check(own, "Only the requester can withdraw.", 403);
              status = "Withdrawn";
            } else {
              check(
                row.currentRole &&
                  roles.includes(row.currentRole) &&
                  snap.stages[stage]?.id === row.currentRole,
                "This stage requires another approver.",
                403,
              );
              check(
                !snap.separate ||
                  (userId !== row.owner &&
                    !hist.some((h) => h.actor === userId && ["submit", "approve"].includes(h.action))),
                "Independent approval required.",
                403,
              );
              if (action === "approve") {
                if (snap.separate)
                  await resolveStages(
                    tx,
                    companyId,
                    snap.stages.slice(stage + 1).map((s) => s.id),
                    true,
                    new Set([row.owner, userId, ...hist.map((h) => h.actor)]),
                  );
                stage++;
                currentRole = snap.stages[stage]?.id ?? null;
                status = currentRole ? "Under Review" : "Approved";
              } else status = action === "return" ? "Returned" : "Rejected";
            }
          }
          const updated = await tx.proposal.update({
            where: { companyId, id: proposalId, version: row.version },
            data: { stage, currentRole, status, version: { increment: 1 } },
          });
          const event = await tx.projectDecision.create({
            data: {
              companyId,
              proposalId,
              revision,
              version: updated.version,
              actor: userId,
              name: user.fullName,
              action,
              comment,
              stage: label,
            },
          });
          await audit(tx, action, proposalId, { revision, stage, status });
          if (status === "Approved") {
            snap.date = today();
            const html = render(snap, status, [...hist, event]);
            const bytes = await pdf(html, { s: { footer: snap.footer } });
            await tx.generatedDocument.create({
              data: {
                companyId,
                kind: "PAPP",
                sourceId: proposalId,
                number: row.number,
                status,
                templateVersion: snap.configVersion,
                snapshot: json(snap),
                html,
                pdf: new Uint8Array(bytes),
                checksum: checksum(bytes),
                generatedBy: userId,
              },
            });
          }
          return { status, version: updated.version };
        },
        { timeout: 55000 },
      );
      res.json(result);
    }),
  );
  router.post(
    "/proposals/:id/files",
    express.raw({ type: "application/octet-stream", limit: "5mb" }),
    api(async (req, res, ctx) => {
      ctx.need("upload");
      const b = req.body as Buffer;
      check(Buffer.isBuffer(b) && b.length > 12, "Select a PDF, JPEG or PNG file up to 5 MB.");
      const mime =
        b.subarray(0, 5).toString() === "%PDF-" && b.subarray(-1024).includes("%%EOF")
          ? "application/pdf"
          : b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" && b.subarray(-12).includes("IEND")
            ? "image/png"
            : b[0] === 255 && b[1] === 216 && b[2] === 255 && b.at(-1) === 217
              ? "image/jpeg"
              : "";
      const name = z
        .string()
        .trim()
        .min(1)
        .max(150)
        .regex(/^[^\\/\x00-\x1F]+$/)
        .parse(req.query.name);
      check(
        mime &&
          (mime === "application/pdf" ? /\.pdf$/i : mime === "image/png" ? /\.png$/i : /\.jpe?g$/i).test(
            name,
          ),
        "The file must match its PDF, PNG or JPEG extension.",
      );
      const v = z.coerce.number().int().positive().parse(req.query.version);
      const { companyId, userId } = ctx;
      await db.$transaction(async (tx) => {
        const id = uuid.parse(req.params.id);
        await tx.$queryRaw`SELECT id FROM project_proposals WHERE id=${id}::uuid AND company_id=${companyId}::uuid FOR UPDATE`;
        const row = await ctx.get(tx, id);
        check(
          row.status === "Draft" && (row.owner === userId || ctx.can("all")) && row.version === v,
          "Reload the editable draft first.",
          409,
        );
        check((await ctx.files(tx, id, row.revision)).length < 30, "Maximum 30 supporting files.");
        const file = await tx.proposalFile.create({
          data: {
            companyId,
            proposalId: id,
            revision: row.revision,
            name,
            mime,
            actor: userId,
            content: new Uint8Array(b),
          },
          select: { id: true },
        });
        await tx.proposal.update({ where: { id, companyId }, data: { version: { increment: 1 } } });
        await ctx.audit(tx, "upload", id, { file: file.id });
      });
      res.json({ version: v + 1 });
    }),
  );
  router.get(
    "/proposals/:id/files/:file",
    api(async (req, res, ctx) => {
      const row = await ctx.get(db, req.params.id);
      const file = await db.proposalFile.findFirst({
        where: { id: uuid.parse(req.params.file), companyId: ctx.companyId, proposalId: row.id },
      });
      check(file, "Attachment unavailable.", 404);
      await ctx.audit(db, "file.download", row.id, { file: file.id });
      res.attachment(file.name).type("application/octet-stream").send(Buffer.from(file.content));
    }),
  );
  router.get(
    "/proposals/:id/report",
    api(async (req, res, ctx) => {
      const { companyId, get, audit, need } = ctx;
      const row = await get(db, req.params.id);
      const format = z.enum(["html", "pdf", "print", "xlsx"]).parse(req.query.format);
      const kind = z
        .enum(["approval", "feasibility", "investment", "charter", "history"])
        .default("approval")
        .parse(req.query.kind);
      need("generate");
      if (format !== "html") need("export");
      const revision = z.coerce
        .number()
        .int()
        .min(1)
        .max(row.revision)
        .default(row.revision)
        .parse(req.query.revision);
      const hist = await ctx.history(db, row.id, revision);
      const archived =
        row.status === "Approved" && revision === row.revision
          ? await db.generatedDocument.findFirst({ where: { companyId, kind: "PAPP", sourceId: row.id } })
          : null;
      const snap = archived
        ? (archived.snapshot as unknown as Snapshot)
        : await ctx.snapshot(db, row, revision);
      const status = revision === row.revision ? row.status : "Returned";
      await audit(db, "report." + format, row.id, { revision, kind });
      if (format === "xlsx") return excel(res, await investment(snap));
      const html = archived && kind === "approval" ? archived.html : render(snap, status, hist, kind);
      if (format === "html") return res.json({ html });
      const bytes =
        archived && kind === "approval"
          ? Buffer.from(archived.pdf)
          : await pdf(html, { s: { footer: snap.footer } });
      if (archived && kind === "approval")
        check(checksum(bytes) === archived.checksum, "Archive integrity check failed.", 503);
      res
        .set("Content-Disposition", format === "pdf" ? 'attachment; filename="proposal.pdf"' : "inline")
        .type("application/pdf")
        .send(bytes);
    }),
  );
  router.get(
    "/master/:id",
    api(async (req, res, ctx) => {
      const project = await db.project.findFirst({
        where: { ...ctx.projectAccess, id: uuid.parse(req.params.id) },
        include: { members: true, proposal: true },
      });
      check(project, "Project unavailable.", 404);
      const { proposal: row, investment, ...rest } = project;
      const snap = await ctx.snapshot(db, row);
      const { scope, objectives, deliverables, location, billing, priority, overview } = snap.data;
      const activity = await db.auditLog.findMany({
        where: { companyId: ctx.companyId, entityType: "Project", entityId: project.id },
        select: { actorUserId: true, action: true, createdAt: true, details: true },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      res.json({
        ...rest,
        investment: ctx.can("finance") ? investment : undefined,
        source: row.number,
        revision: row.revision,
        scope,
        objectives,
        deliverables,
        location,
        billing,
        priority,
        overview,
        customerName: snap.names[snap.data.customer],
        activity,
        manage: ctx.can("manage") && (ctx.can("all") || project.manager === ctx.userId),
      });
    }),
  );
  router.patch(
    "/master/:id",
    api(async (req, res, ctx) => {
      ctx.need("manage");
      const { companyId } = ctx;
      const id = uuid.parse(req.params.id);
      const input = z
        .object({
          version,
          status: z.string().optional(),
          members: z.array(uuid).max(200).optional(),
          reason: z.string().trim().min(1).max(500),
        })
        .parse(req.body);
      await db.$transaction(async (tx) => {
        const project = await tx.project.findFirst({ where: { ...ctx.projectAccess, id } });
        check(
          project && (ctx.can("all") || project.manager === ctx.userId),
          "Project manager permission required.",
          403,
        );
        const allowed: Record<string, string[]> = {
          Planned: ["Active", "Cancelled"],
          Active: ["On Hold", "Completed", "Cancelled"],
          "On Hold": ["Active", "Cancelled"],
          Completed: ["Active"],
        };
        const status = input.status ?? project.status;
        check(!input.status || allowed[project.status]?.includes(status), "Transition unavailable.");
        check(project.status !== "Cancelled" && project.status !== "Closed", "Inactive project.");
        await tx.project.update({
          where: { companyId, id, version: input.version },
          data: {
            version: { increment: 1 },
            status,
            actualStart: status === "Active" && !project.actualStart ? new Date() : undefined,
            actualEnd: status === "Completed" ? new Date() : null,
          },
        });
        if (input.status==="Completed"||input.status==="Cancelled"){
          const scope={companyId,projectId:id};
          const { _sum }=await tx.projectCost.aggregate({where:scope,_sum:{commitment:true,reserved:true}});
          check(!(_sum.commitment?.gt(0)||_sum.reserved?.gt(0)),"Resolve open commitments and reservations before ending this project.",409);
          check(!await tx.costRequest.count({where:{...scope,status:"Pending"}}),"Resolve pending cost requests first.",409);
        }
        if (input.status === "Completed" || input.members) {
          const work = await schedule(tx, { companyId, projectId: id }, false);
          const open = work.tasks.filter((t) => !t.parent && !["Completed", "Cancelled"].includes(t.status));
          const outstanding = work.milestones.filter((m) => m.status !== "Accepted");
          if (input.status === "Completed") {
            check(
              !open.length && !outstanding.length,
              "Complete open tasks and accept outstanding milestones first.",
              409,
            );
            for (const kind of ["Budget", "Schedule"]) {
              const latest = await tx.planningVersion.findFirst({
                where: { companyId, projectId: id, kind },
                orderBy: { version: "desc" },
              });
              check(
                latest?.status !== "Submitted",
                "Resolve pending budget and schedule submissions first.",
                409,
              );
            }
          }
          if (input.members) {
            const retained = new Set([...input.members, project.manager, project.sponsor]);
            check(
              open.every((t) => !t.assignee || retained.has(t.assignee)) &&
                outstanding.every((m) => retained.has(m.owner)),
              "Reassign open tasks and milestones before removing members.",
              409,
            );
          }
        }
        if (input.members) {
          const ids = [...new Set([...input.members, project.manager, project.sponsor])];
          check(
            (await tx.user.count({ where: { companyId, isActive: true, id: { in: ids } } })) === ids.length,
            "Invalid project member.",
          );
          await tx.projectMember.deleteMany({ where: { companyId, projectId: id, userId: { notIn: ids } } });
          await tx.projectMember.createMany({
            data: ids.map((userId) => ({ companyId, userId, projectId: id })),
            skipDuplicates: true,
          });
        }
        await ctx.audit(tx, "update", id, {
          previous: project.status,
          status,
          reason: input.reason,
          members: input.members,
        });
      });
      res.json({ ok: true });
    }),
  );
  const plans = api(planning(db));
  router.get(["/master/:id/plan", "/master/:id/plan/files/:file"], plans);
  router.post("/master/:id/plan", express.raw({ type: "application/octet-stream", limit: "5mb" }), plans);
  const costing=api(costs(db));
  router.get(["/cost-options","/master/:id/costs"],costing);
  router.post("/master/:id/costs",costing);
  return router;
}
