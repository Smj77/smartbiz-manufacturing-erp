import {enforce} from "./ledger";
﻿import { Prisma, PrismaClient, Project } from "@prisma/client";
import { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { check, configuration, defaults } from "./business";
import {
  baseline,
  Budget,
  budgetSnapshot,
  Details,
  iso,
  milestone,
  progress,
  reason,
  schedule,
  Scope,
  signoff,
  task,
  today,
  Tx,
} from "./schedule";
import { planningReport } from "./planningReport";
const json = (v: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(v));
const uuid = z.string().uuid();
export function planning(db: PrismaClient) {
  return async (req: Request, res: Response) => {
    const { companyId, userId, permissions: p } = req.smartbizAuth!;
    const projectId = uuid.parse(req.params.id);
    const scope = { companyId, projectId };
    const access: Prisma.ProjectWhereInput = {
      companyId,
      id: projectId,
      ...(p.has("Projects:all") ? {} : { members: { some: { companyId, userId } } }),
    };
    const finance = p.has("Projects:finance"),
      plan = p.has("ProjectPlanning:edit");
    const requireGrant = (grant: string) => check(p.has(grant), "Missing permission: " + grant, 403);
    const audit = (tx: Tx, action: string, details: Prisma.InputJsonObject = {}) =>
      tx.auditLog.create({
        data: {
          companyId,
          actorUserId: userId,
          entityId: projectId,
          entityType: "Project",
          action: "project." + action,
          details,
        },
      });
    const fileId = req.params.file;
    if (req.method === "GET") {
      const project = await db.project.findFirst({ where: access });
      check(project, "Project unavailable.", 404);
      if (fileId) {
        const file = await db.planningFile.findFirst({ where: { ...scope, id: uuid.parse(fileId) } });
        check(file, "File unavailable.", 404);
        await audit(db, "plan.download", { file: file.id });
        return res.attachment(file.name).type("application/octet-stream").send(Buffer.from(file.content));
      }
      const data = await db.$transaction(
        async (tx) => {
          const current = await tx.project.findFirst({ where: access });
          check(current, "Project unavailable.", 404);
          const s = await schedule(tx, scope, finance);
          const versions = await tx.planningVersion.findMany({
            where: { ...scope, kind: finance ? undefined : "Schedule" },
            orderBy: { version: "desc" },
          });
          const files = await tx.planningFile.findMany({
            where: scope,
            select: { id: true, name: true, taskId: true, milestoneId: true },
          });
          const members = await tx.projectMember.findMany({ where: scope, select: { userId: true } });
          const approved = versions.find((v) => v.kind === "Schedule" && v.status === "Approved");
          return {
            ...s,
            version: current.version,
            projectStatus: current.status,
            versions,
            files,
            members: members.map((m) => m.userId),
            changed: !!approved && !same(approved.snapshot, baseline(s)),
          };
        },
        { isolationLevel: "RepeatableRead" },
      );
      if (req.query.report) {
        requireGrant("Projects:generate");
        requireGrant("Projects:export");
        const report = z.enum(["Schedule", "Milestones", "Budget", "Gantt"]).parse(req.query.report);
        if (report === "Budget") requireGrant("Projects:finance");
        const format = z.enum(["pdf", "xlsx", "print"]).parse(req.query.format);
        await audit(db, "plan.export", { report, format });
        return planningReport(res, project, data, report, format);
      }
      return res.json(data);
    }
    const upload = Buffer.isBuffer(req.body);
    check(upload || req.is("application/json"), "JSON required.", 415);
    const action = upload ? "file" : z.string().parse(req.body?.action);
    const input = upload ? req.query : req.body.data;
    const version = z.coerce
      .number()
      .int()
      .positive()
      .parse(upload ? req.query.version : req.body.version);
    await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM projects WHERE company_id=${companyId}::uuid AND id=${projectId}::uuid FOR UPDATE`;
        const project = await tx.project.findFirst({ where: access });
        check(project, "Project unavailable.", 404);
        check(project.version === version, "Project changed. Reload the plan before saving.", 409);
        check(["Planned", "Active", "On Hold"].includes(project.status), "This project is read-only.", 409);
        const start = iso(project.plannedStart),
          end = iso(project.plannedEnd);
        const s = await schedule(tx, scope, true);
        const members = (await tx.projectMember.findMany({ where: scope })).map((m) => m.userId);
        const conf = await tx.projectConfig.findFirst({ where: { companyId }, orderBy: { version: "desc" } });
        const config = conf ? configuration.parse(conf.data) : defaults;
        const versions = await tx.planningVersion.findMany({ where: scope, orderBy: { version: "desc" } });
        const locked = versions.find((v) => v.kind === "Schedule")?.status === "Submitted";
        const activeTask = (id: string) => s.tasks.find((t) => t.id === id);
        const mark = s.milestones.find((m) => m.id === input?.id);
        let log: Prisma.InputJsonObject = {};
        if (action === "task") {
          requireGrant("ProjectPlanning:edit");
          check(!locked, "Resolve the submitted schedule first.", 409);
          const t = task.parse(input),
            old = activeTask(t.id);
          check(!t.id || old, "Invalid task.");
          check(t.start >= start && t.end <= end && t.end >= t.start, "Task dates must fit the project.");
          check(!t.assignee || members.includes(t.assignee), "Assign a project member.");
          const parent = activeTask(t.parentId);
          check(
            !t.parentId ||
              (parent && (parent.parent || parent.status === "Not Started") && !parent.predecessors.length),
            "Choose an unstarted parent without dependencies.",
          );
          check(
            t.predecessors.every((id) => activeTask(id)) &&
              new Set(t.predecessors).size === t.predecessors.length,
            "Invalid or duplicate predecessor.",
          );
          check(t.estimate === undefined || finance, "Cost access required.", 403);
          const id = t.id || randomUUID();
          const fields = {
            name: t.name,
            start: new Date(t.start),
            end: new Date(t.end),
            parentId: t.parentId || null,
            assignee: t.assignee || null,
            weight: t.weight,
            details: json({
              kind: t.kind,
              department: t.department,
              description: t.description,
              priority: t.priority,
              hours: t.hours,
              estimate: t.estimate ?? old?.estimate,
              actualStart: old?.parent ? undefined : old?.actualStart,
              actualEnd: old?.parent ? undefined : old?.actualEnd,
              comment: old?.comment,
            }),
          };
          if (old) await tx.projectTask.update({ where: { ...scope, id }, data: fields });
          else
            await tx.projectTask.create({
              data: {
                ...scope,
                ...fields,
                id,
                code: "T" + String(s.tasks.length + 1).padStart(3, "0"),
                status: "Not Started",
                progress: 0,
              },
            });
          await tx.taskLink.deleteMany({ where: { ...scope, successor: id } });
          if (t.predecessors.length)
            await tx.taskLink.createMany({
              data: t.predecessors.map((predecessor) => ({ ...scope, successor: id, predecessor })),
            });
          log = { task: id };
        } else if (action === "progress") {
          const value = progress.parse(input),
            t = activeTask(value.id);
          check(t && !t.parent, "Only leaf tasks accept progress.");
          check(
            plan || (p.has("ProjectTasks:edit") && t.assignee === userId),
            "Only assigned staff or planners can update this task.",
            403,
          );
          const { id, status, actualStart, actualEnd, comment } = value;
          check(status !== "Cancelled" || plan, "Only a planner can cancel tasks.", 403);
          const begun = !["Not Started", "Cancelled"].includes(status);
          check(!begun || actualStart, "Enter an actual start date.");
          check(!actualStart || (actualStart <= today() && actualStart >= start), "Invalid actual start.");
          check(
            status !== "Completed" || (actualEnd && actualEnd >= actualStart && actualEnd <= today()),
            "Enter a valid completion date.",
          );
          check(
            !begun || status === "Completed" || value.progress < 100,
            "Select Completed for 100% progress.",
          );
          const existing = await tx.projectTask.findFirstOrThrow({ where: { ...scope, id } });
          const details = {
            ...(existing.details as Details),
            actualStart: begun ? actualStart : "",
            actualEnd: status === "Completed" ? actualEnd : "",
            comment,
          };
          const percent = status === "Completed" ? 100 : begun ? value.progress : 0;
          await tx.projectTask.update({
            where: { ...scope, id },
            data: { status, progress: percent, details: json(details) },
          });
          log = { task: id, status, percent, comment };
        } else if (action === "milestone") {
          requireGrant("ProjectPlanning:edit");
          check(!locked, "Resolve the submitted schedule first.", 409);
          const m = milestone.parse(input);
          check(!m.id || mark?.status === "Open", "Only open milestones can be edited.");
          check(
            m.target >= start && m.target <= end && members.includes(m.owner),
            "Check the target date and member.",
          );
          check(!m.taskId || activeTask(m.taskId), "Unknown task.");
          const fields = {
            target: new Date(m.target),
            owner: m.owner,
            name: m.name,
            taskId: m.taskId || null,
            details: json({
              criteria: m.criteria,
              description: m.description,
              approval: m.approval,
              deliverables: m.deliverables,
            }),
          };
          if (m.id) await tx.projectMilestone.update({ where: { ...scope, id: m.id }, data: fields });
          else
            await tx.projectMilestone.create({
              data: {
                ...scope,
                ...fields,
                code: "M" + String(s.milestones.length + 1).padStart(3, "0"),
                status: "Open",
              },
            });
          log = { name: m.name };
        } else if (["complete", "accept", "return"].includes(action)) {
          const value = signoff.parse(input);
          check(mark, "Milestone unavailable.", 404);
          const current = await tx.projectMilestone.findFirstOrThrow({ where: { ...scope, id: value.id } });
          const fields = current.details as Prisma.JsonObject;
          let status = "Accepted";
          if (action === "complete") {
            check(
              mark.status === "Open" && (plan || (mark.owner === userId && p.has("ProjectTasks:edit"))),
              "Only the owner or planner can complete open milestones.",
              403,
            );
            check(
              value.actual && value.actual >= start && value.actual <= today() && value.evidence,
              "Provide the actual date and completion evidence.",
            );
            if (mark.taskId)
              check(activeTask(mark.taskId)?.status === "Completed", "Finish the linked task first.");
            status = mark.approval ? "Awaiting approval" : "Accepted";
            Object.assign(fields, { submittedBy: userId, evidence: value.evidence, actual: value.actual });
          } else {
            requireGrant("ProjectMilestones:approve");
            check(
              mark.status === "Awaiting approval" && mark.submittedBy !== userId,
              "Independent approval required.",
              403,
            );
            if (action === "return") {
              check(value.evidence, "Return reason required.");
              status = "Open";
            }
            Object.assign(fields, {
              signedBy: userId,
              decision: value.evidence,
              signedAt: new Date().toISOString(),
            });
          }
          await tx.projectMilestone.update({
            where: { ...scope, id: value.id },
            data: { status, details: json(fields) },
          });
          log = { milestone: value.id, status, comment: value.evidence };
        } else if (action === "file") {
          requireGrant("Projects:upload");
          const b = req.body as Buffer,
            name = z
              .string()
              .regex(/^[^\\/\x00-\x1F]{1,140}\.(pdf|png|jpe?g)$/i)
              .parse(input.name);
          const id = uuid.parse(input.id);
          const t = activeTask(id);
          check(
            (t || mark) && (plan || t?.assignee === userId || mark?.owner === userId),
            "Assignment required.",
            403,
          );
          check(!mark || mark.status === "Open", "Milestone evidence is locked.");
          check(
            b.length > 12 &&
              b.length <= 5242880 &&
              (/\.pdf$/i.test(name)
                ? b.subarray(0, 5).toString() === "%PDF-" && b.subarray(-1024).includes("%%EOF")
                : /\.png$/i.test(name)
                  ? b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
                    b.subarray(-12).includes("IEND")
                  : b[0] === 255 && b[1] === 216 && b.at(-1) === 217),
            "Invalid file or file over 5 MB.",
          );
          const attachment = await tx.planningFile.create({
            data: {
              ...scope,
              taskId: t ? id : null,
              milestoneId: mark ? id : null,
              name,
              actor: userId,
              content: new Uint8Array(b),
            },
            select: { id: true },
          });
          log = { file: attachment.id };
        } else {
          const kind = z.enum(["Budget", "Schedule"]).parse(input?.kind);
          const financial = kind === "Budget";
          if (financial) requireGrant("Projects:finance");
          const submit = action === "submit";
          check(submit || action === "approve" || action === "reject", "Invalid operation.");
          requireGrant(
            (financial ? "ProjectBudgets" : "ProjectPlanning") + ":" + (submit ? "edit" : "approve"),
          );
          const events = versions.filter((v) => v.kind === kind),
            last = events[0],
            approved = events.find((e) => e.status === "Approved");
          const note = reason.parse(input.reason);
          let snapshot: Prisma.InputJsonValue;
          if (submit) {
            check(last?.status !== "Submitted", "Resolve the current submission first.", 409);
            if (financial) {
              const money = budgetSnapshot(input.budget, s, config.categories, start, end);
              if (money.kind === "Transfer") {
                check(approved, "Approve the original budget before transferring.");
                const prev = approved.snapshot as unknown as Budget;
                check(prev.total === money.total, "Transfers must preserve the approved total.");
                const totals = (b: Budget) =>
                  b.lines.reduce<Record<string, Prisma.Decimal>>((a, l) => {
                    a[l.category] = (a[l.category] ?? new Prisma.Decimal(0)).plus(l.amount);
                    return a;
                  }, Object.create(null));
                const a = totals(prev),
                  b = totals(money);
                check(
                  Object.keys(a).some((k) => a[k].gt(b[k] ?? 0)),
                  "Move an amount between categories.",
                );
              } else if (!approved)
                check(
                  project.investment.eq(money.total),
                  "The initial budget must match the approved investment.",
                );
              snapshot = json(money);
            } else {
              check(s.tasks.length, "Add tasks before submitting a baseline.");
              snapshot = json(baseline(s));
            }
          } else {
            check(last?.status === "Submitted", "There is no pending submission.", 409);
            check(last.actor !== userId, "A different user must review the submission.", 403);
            snapshot = json(last.snapshot);
          }
          const number = submit ? (last?.number ?? 0) + 1 : last.number;
          const status = submit ? "Submitted" : action === "approve" ? "Approved" : "Rejected";
          await tx.planningVersion.create({
            data: {
              ...scope,
              kind,
              number,
              status,
              reason: note,
              actor: userId,
              version: version + 1,
              snapshot,
            },
          });
          if(financial&&status==="Approved")await enforce(tx,project);
          log = { kind, number, status };
        }
        const next = await schedule(tx, scope, true);
        for (const m of next.milestones)
          if (m.taskId && m.status !== "Open")
            check(
              next.tasks.find((t) => t.id === m.taskId)?.status === "Completed",
              "Resolve the linked milestone before reopening its task.",
            );
        await tx.project.update({
          where: { id: projectId, companyId, version },
          data: { version: { increment: 1 } },
        });
        await audit(tx, "plan." + action, log);
      },
      { timeout: 15000 },
    );
    res.json({ ok: true });
  };
}
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([k, v]) => same(v, (b as Record<string, unknown>)[k]))
  );
}
