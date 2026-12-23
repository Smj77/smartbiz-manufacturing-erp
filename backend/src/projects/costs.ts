import { PrismaClient, Prisma, ProjectCost } from "@prisma/client";
import { Request, Response } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { escapeExpression as escape } from "handlebars";
import { check } from "./business";
import {
  access,
  audit,
  balance,
  movementIndex,
  config,
  D,
  enforce,
  info,
  lock,
  need,
  post,
  summary,
  validateCoding,
} from "./ledger";
import { move } from "./stock";
import { workbook } from "./reports";
import { pdf } from "../documents/render";
const id = z.string().uuid();
const request = z.object({
  kind: z.enum(["Expense", "Adjustment", "Exception"]),
  taskId: id.optional(),
  category: z.string().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  amount: z
    .string()
    .regex(/^\d{1,14}(\.\d{1,2})?$/)
    .refine((v) => new D(v).gt(0)),
});
const review = z.object({
  id,
  decision: z.enum(["Approved", "Rejected"]),
  comment: z.string().trim().min(1).max(500),
});
export function costs(db: PrismaClient) {
  return async (req: Request, res: Response) => {
    const a = req.smartbizAuth!,
      { companyId, userId } = a;
    const where = access(a);
    const projects = await db.project.findMany({
      where,
      select: { id: true, name: true, code: true, currency: true, status: true },
      orderBy: { code: "desc" },
    });
    const tasks = await db.projectTask.findMany({
      where: { companyId, projectId: { in: projects.map((p) => p.id) }, status: { not: "Cancelled" } },
      select: { id: true, code: true, name: true, projectId: true },
    });
    const settings = await config(db, companyId);
    if (!req.params.id) return res.json({ projects, tasks, categories: settings.categories });
    const projectId = id.parse(req.params.id),
      scope = { companyId, projectId };
    if (req.method === "GET") {
      const p = await db.project.findFirst({ where: { ...where, id: projectId } });
      check(p, "Project unavailable.", 404);
      const { entries, requests, totals } = await db.$transaction(
        async (tx) => ({
          entries: await tx.projectCost.findMany({
            where: scope,
            orderBy: [{ postedAt: "desc" }, { number: "desc" }],
          }),
          requests: await tx.costRequest.findMany({ where: scope, orderBy: { createdAt: "desc" } }),
          totals: await summary(tx, p),
        }),
        { isolationLevel: "RepeatableRead" },
      );
      const name = (key: string | null) => tasks.find((t) => t.id === key)?.code || "";
      const stocks = a.permissions.has("Inventory:view");
      const items = await db.item.findMany({
        where: {
          companyId,
          ...(stocks
            ? { isActive: true }
            : { id: { in: entries.flatMap((r) => (r.itemId ? [r.itemId] : [])) } }),
        },
        select: { id: true, itemCode: true, name: true, ...(stocks ? { standardCost: true } : {}) },
        orderBy: { itemCode: "asc" },
      });
      const warehouses = await db.warehouse.findMany({
        where: { companyId },
        select: { id: true, name: true },
      });
      const byCategory = new Map<
        string,
        { category: string; budget: Prisma.Decimal; actual: Prisma.Decimal; commitment: Prisma.Decimal }
      >();
      function group(category: string) {
        if (!byCategory.has(category))
          byCategory.set(category, { category, budget: new D(0), actual: new D(0), commitment: new D(0) });
        return byCategory.get(category)!;
      }
      for (const l of totals.lines) {
        const g = group(l.category);
        g.budget = g.budget.plus(l.amount);
      }
      for (const r of entries) {
        const g = group(r.category);
        g.actual = g.actual.plus(r.actual);
        g.commitment = g.commitment.plus(r.commitment);
      }
      const categories = Array.from(byCategory.values()).map((g) => ({
        ...g,
        available: g.budget.minus(g.actual).minus(g.commitment),
      }));
      const index = movementIndex(entries);
      const rows = entries.map((r) => ({
        ...r,
        ...balance(r, entries, index),
        task: name(r.taskId),
        item: items.find((i) => i.id === r.itemId)?.itemCode ?? "",
      }));
      if (req.query.report) {
        need(a, "ProjectCosts:export", "Projects:generate", "Projects:export");
        const report = z
          .enum(["Budget", "Commitments", "Procurement", "Materials", "Ledger"])
          .parse(req.query.report);
        const format = z.enum(["pdf", "xlsx", "print"]).parse(req.query.format);
        const filtered = rows.filter(
          (r) =>
            report === "Ledger" ||
            (report === "Procurement" && r.purchaseLineId) ||
            (report === "Materials" && ["Issue", "Material return", "Stock issue"].includes(r.kind)) ||
            (report === "Materials" &&
              ["Receive", "Purchase return"].includes(r.kind) &&
              info(r).policy === "Direct") ||
            (report === "Commitments" &&
              r.remaining.gt(0) &&
              (r.kind === "Order" || (r.kind === "Receive" && info(r).policy === "Stock"))),
        );
        const table =
          report === "Commitments"
            ? [
                ["Number", "PO", "Stage", "WBS", "Category", "Item", "Open qty", "Open value"],
                ...filtered.map((r) => [
                  r.number,
                  info(r).po ?? "",
                  r.kind === "Order" ? "Awaiting receipt" : "Reserved",
                  r.task,
                  r.category,
                  r.item,
                  +r.remaining,
                  +r.value,
                ]),
                ["Total", "", "", "", "", "", "", +totals.commitment],
              ]
            : report === "Budget"
              ? [
                  ["Category", "Approved", "Actual", "Committed", "Available"],
                  ...categories.map((g) => [g.category, +g.budget, +g.actual, +g.commitment, +g.available]),
                  ["Total", +totals.approved, +totals.actual, +totals.commitment, +totals.available],
                ]
              : [
                  [
                    "Number",
                    "Date",
                    "Event",
                    "PO / source",
                    "WBS",
                    "Category",
                    "Item",
                    "Qty",
                    "Actual",
                    "Commitment",
                  ],
                  ...filtered.map((r) => [
                    r.number,
                    r.postedAt.toISOString().slice(0, 10),
                    r.kind,
                    info(r).po || info(r).origin || r.description,
                    r.task,
                    r.category,
                    r.item,
                    +r.quantity,
                    +r.actual,
                    +r.commitment,
                  ]),
                ];
        await audit(db, a, projectId, "export", { report, format });
        if (format === "xlsx")
          return res
            .attachment(report + ".xlsx")
            .type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            .send(await workbook({ [report]: table }));
        const lines = table.map(
          (r) => "<tr>" + r.map((c) => "<td>" + escape(String(c)) + "</td>").join("") + "</tr>",
        );
        const html =
          "<style>@page{size:A4 landscape;margin:15mm}body{font:10pt Arial;color:#143552;print-color-adjust:exact}table{border-collapse:collapse;table-layout:fixed;width:100%}td{padding:6px;border:1px solid #ccd9e5;overflow-wrap:anywhere}tr{break-inside:avoid}thead{display:table-header-group;background:#00345b;color:white}</style><h1>" +
          escape(p.code + " · " + p.name + " · " + report + " · " + p.currency) +
          "</h1><table><thead>" +
          lines.shift() +
          "</thead><tbody>" +
          lines.join("") +
          "</tbody></table>";
        return res
          .set(
            "Content-Disposition",
            format === "print" ? "inline" : "attachment; filename=" + report + ".pdf",
          )
          .type("application/pdf")
          .send(await pdf(html, { s: { footer: p.code } }));
      }
      return res.json({
        rows,
        requests,
        totals,
        categories,
        items,
        warehouses,
        settings: settings.categories,
        tasks: tasks.filter((t) => t.projectId === projectId),
        status: p.status,
        currency: p.currency,
      });
    }
    check(req.is("application/json"), "JSON required.", 415);
    const key = id.parse(req.body?.key),
      action = z.string().parse(req.body?.action);
    const result = await db.$transaction(
      async (tx) => {
        const p = await lock(
          tx,
          a,
          projectId,
          ["Cancel", "Material return", "Purchase return", "Reverse", "Review"].includes(action),
        );
        const duplicate = await tx.projectCost.findFirst({ where: { ...scope, requestKey: key } });
        if (duplicate || (await tx.costRequest.findFirst({ where: { ...scope, requestKey: key } })))
          return { replayed: true };
        if (action === "Request") {
          need(a, "ProjectCosts:create");
          const v = request.parse(req.body);
          if (v.kind === "Expense") need(a, "Expenses:create");
          await validateCoding(tx, p, v.category, v.taskId);
          const s = await summary(tx, p);
          if (v.kind === "Exception")
            check(
              s.control === "Approval" && new D(v.amount).gt(s.limit),
              "Enter a spending ceiling above the current limit under Approval mode.",
            );
          const created = await tx.costRequest.create({
            data: { ...scope, ...v, actor: userId, requestKey: key, budgetVersion: s.version },
          });
          await audit(tx, a, projectId, "request", { id: created.id, kind: v.kind });
          return { id: created.id };
        }
        if (action === "Review") {
          need(a, "ProjectCosts:approve");
          const v = review.parse(req.body);
          const r = await tx.costRequest.findFirst({ where: { ...scope, id: v.id } });
          check(r && r.status === "Pending", "Request unavailable or already reviewed.", 409);
          check(r.actor !== userId, "Independent review required.", 403);
          if (r.kind === "Expense") need(a, "Expenses:approve");
          const prior = r.kind === "Exception" ? await summary(tx, p) : null;
          await tx.costRequest.update({
            where: { id: r.id, ...scope, status: "Pending" },
            data: { reviewer: userId, decidedAt: new Date(), status: v.decision, comment: v.comment },
          });
          await audit(tx, a, projectId, "review", { id: v.id, status: v.decision });
          if (v.decision === "Rejected") return { id: r.id };
          check(p.status !== "On Hold", "Resume the project before approving costs.");
          if (r.kind === "Exception") {
            const s = prior!;
            check(
              s.control === "Approval" && r.budgetVersion === s.version && r.amount.gt(s.limit),
              "Limit or approved budget changed. Reject and request again.",
              409,
            );
            return { id: r.id };
          }
          await validateCoding(tx, p, r.category, r.taskId);
          const sourceId = r.kind === "Expense" ? randomUUID() : r.id;
          if (r.kind === "Expense")
            await tx.$executeRaw`INSERT INTO expenses(id,company_id,category,description,amount,created_by) VALUES(${sourceId}::uuid,${companyId}::uuid,${r.category},${r.description},${r.amount},${r.actor}::uuid)`;
          return post(tx, a, p, {
            kind: r.kind,
            actor: r.actor,
            approver: userId,
            sourceId,
            sourceLine: r.id,
            taskId: r.taskId,
            category: r.category,
            quantity: new D(1),
            description: r.description,
            actual: r.amount,
            requestKey: key,
            details: { value: r.amount.toFixed(2) },
          });
        }
        return move(tx, a, p, req.body);
      },
      { timeout: 25000 },
    );
    res.json(result);
  };
}
