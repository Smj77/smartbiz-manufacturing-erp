import { Prisma, Project, ProjectCost, PurchaseOrder, PurchaseOrderLine } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { check, configuration, defaults } from "./business";
import { Budget, today, Tx } from "./schedule";
import { allocateNumber } from "../documents/config";
import { amounts } from "../documents/data";
export const D = Prisma.Decimal;
export type Auth = NonNullable<Express.Request["smartbizAuth"]>;
export const quantity = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,3})?$/)
  .refine((x) => new D(x).gt(0), "Quantity must be positive.");
export const assignment = z.object({
  projectId: z.string().uuid(),
  taskId: z.string().uuid().or(z.literal("")).default(""),
  category: z.string().trim().min(1).max(80),
  quantity,
  policy: z.enum(["Direct", "Stock"]),
  tax: z.enum(["Include", "Exclude"]),
  exchange: z
    .string()
    .regex(/^\d{1,8}(\.\d{1,6})?$/)
    .refine((x) => new D(x).gt(0))
    .default("1"),
});
export type Split = z.infer<typeof assignment>;
export type Info = {
  value: string;
  policy?: string;
  po?: string;
  poId?: string;
  exchange?: string;
  tax?: string;
  origin?: string;
  receipt?: string;
  replacement?: boolean;
  orderCurrency?: string;
  warning?: string;
};
export const info = (r: ProjectCost) => r.details as Info;
export function need(a: Auth, ...grants: string[]) {
  check(
    grants.every((g) => a.permissions.has(g)),
    "Insufficient permission for project costing.",
    403,
  );
}
export function access(a: Auth): Prisma.ProjectWhereInput {
  need(a, "Projects:view", "Projects:finance", "ProjectCosts:view");
  return {
    companyId: a.companyId,
    ...(a.permissions.has("Projects:all")
      ? {}
      : { members: { some: { companyId: a.companyId, userId: a.userId } } }),
  };
}
export async function lock(tx: Tx, a: Auth, id: string, allowHold = false) {
  await tx.$queryRaw`SELECT id FROM projects WHERE company_id=${a.companyId}::uuid AND id=${id}::uuid FOR UPDATE`;
  const project = await tx.project.findFirst({ where: { ...access(a), id } });
  check(project, "Project unavailable.", 404);
  check(
    ["Active", "Planned"].includes(project.status) || (allowHold && project.status === "On Hold"),
    "Project is not open for this operation.",
    409,
  );
  return project;
}
export async function config(tx: Tx, companyId: string) {
  const row = await tx.projectConfig.findFirst({ where: { companyId }, orderBy: { version: "desc" } });
  return row ? configuration.parse(row.data) : defaults;
}
export async function validateCoding(tx: Tx, p: Project, category: string, taskId?: string | null) {
  const c = await config(tx, p.companyId);
  check(c.categories.includes(category), "Choose a project cost category.");
  if (taskId)
    check(
      await tx.projectTask.findFirst({
        where: { companyId: p.companyId, projectId: p.id, id: taskId, status: { not: "Cancelled" } },
      }),
      "Choose a valid project task.",
    );
}
export async function summary(tx: Tx, p: Project) {
  const where = { companyId: p.companyId, projectId: p.id };
  const v = await tx.planningVersion.findFirst({
    where: { ...where, kind: "Budget", status: "Approved" },
    orderBy: { version: "desc" },
  });
  const b = v?.snapshot as Budget | undefined;
  const { _sum } = await tx.projectCost.aggregate({ where, _sum: { actual: true, commitment: true } });
  const approved = new D(b?.total ?? 0),
    actual = _sum.actual ?? new D(0),
    commitment = _sum.commitment ?? new D(0);
  const used = actual.add(commitment);
  const cap = await tx.costRequest.findFirst({
    where: { ...where, kind: "Exception", status: "Approved", budgetVersion: v?.version ?? 0 },
    orderBy: { decidedAt: "desc" },
  });
  const c = await config(tx, p.companyId);
  const limit = c.budgetControl === "Approval" && cap?.amount.gt(approved) ? cap.amount : approved;
  const warning =
    c.budgetControl !== "None" && used.gt(0) && used.gte(approved.mul(c.warningPercent).div(100))
      ? used.gt(approved)
        ? "Project exceeds approved budget."
        : "Project reached the budget warning threshold."
      : "";
  return {
    approved,
    actual,
    commitment,
    used,
    available: approved.minus(used),
    utilization: approved.gt(0) ? actual.div(approved).mul(100).toFixed(2) : null,
    limit,
    control: c.budgetControl,
    warning,
    version: v?.version ?? 0,
    lines: b?.lines ?? [],
  };
}
export async function enforce(tx: Tx, p: Project) {
  const s = await summary(tx, p);
  if (s.used.gt(s.limit)) {
    check(s.control !== "Block", "Posting blocked: insufficient approved project budget.", 409);
    check(
      s.control !== "Approval",
      "Obtain independent approval for a higher spending limit before posting.",
      409,
    );
  }
  return s.warning;
}
export async function audit(tx: Tx, a: Auth, id: string, action: string, details: Prisma.InputJsonObject) {
  await tx.auditLog.create({
    data: {
      companyId: a.companyId,
      actorUserId: a.userId,
      entityType: "ProjectCost",
      entityId: id,
      action: "cost." + action,
      details,
    },
  });
}
type Posting = {
  kind: string;
  taskId?: string | null;
  category: string;
  description: string;
  quantity: Prisma.Decimal;
  actual?: Prisma.Decimal;
  commitment?: Prisma.Decimal;
  reserved?: Prisma.Decimal;
  parentId?: string;
  purchaseLineId?: string | null;
  itemId?: string | null;
  warehouseId?: string | null;
  sourceId: string;
  sourceLine: string;
  requestKey: string;
  actor?: string;
  approver?: string;
  details: Info;
};
export async function post(tx: Tx, a: Auth, p: Project, input: Posting) {
  const number = await allocateNumber(tx, a.companyId, "PCT", today(), { prefix: "PCT", padding: 7 });
  const row = await tx.projectCost.create({
    data: {
      actual: 0,
      commitment: 0,
      reserved: 0,
      actor: a.userId,
      ...input,
      details: { ...input.details },
      companyId: p.companyId,
      projectId: p.id,
      number,
      currency: p.currency,
      unitCost: new D(input.details.value).div(input.quantity).toFixed(6),
    },
  });
  let warning = "";
  if (row.actual.add(row.commitment).gt(0)) warning = await enforce(tx, p);
  await audit(tx, a, p.id, row.kind, { number, source: input.sourceId, warning });
  return { row, warning };
}
export type PurchaseInput = { id?: string; allocations?: Split[] };
export async function checkDraft(tx: Tx, a: Auth, orderId: string, lines: PurchaseInput[]) {
  const c = a.companyId;
  const [po] = await tx.$queryRaw<
    { status: string }[]
  >`SELECT status FROM purchase_orders WHERE id=${orderId}::uuid AND company_id=${c}::uuid FOR UPDATE`;
  check(po?.status === "DRAFT", "Only draft orders may be edited.", 409);
  const existing = await tx.purchaseOrderLine.findMany({
    where: { purchaseOrderId: orderId },
    select: { id: true },
  });
  const ids = existing.map((l) => l.id);
  check(
    lines.every((l) => !l.id || ids.includes(l.id)),
    "Invalid purchase order line.",
  );
  const splits = await tx.projectPurchaseSplit.findMany({ where: { companyId: c, lineId: { in: ids } } });
  for (const s of splits) {
    need(a, "ProjectCosts:create");
    const prior = assignment.array().parse(s.allocations);
    for (const x of prior)
      check(
        await tx.project.findFirst({ where: { ...access(a), id: x.projectId } }),
        "Restricted project allocation.",
        403,
      );
  }
}
export async function allocatePurchase(
  tx: Tx,
  a: Auth,
  order: PurchaseOrder & { lines: PurchaseOrderLine[] },
  lines: (PurchaseInput & { itemId: string })[],
  requestKey?: string,
) {
  const all = lines.flatMap((l) => l.allocations ?? []);
  if (!all.length) return "";
  need(a, "ProjectCosts:create");
  check(requestKey, "Project purchase request identifier required.");
  const projects = new Map<string, Project>();
  for (const id of [...new Set(all.map((x) => x.projectId))].sort()) projects.set(id, await lock(tx, a, id));
  let first = true;
  const warnings = new Set<string>();
  for (const line of order.lines) {
    const splits = lines.find((l) => l.itemId === line.itemId)?.allocations ?? [];
    if (!splits.length) continue;
    const total = splits.reduce((n, l) => n.plus(l.quantity), new D(0));
    check(total.lte(line.quantity), "Allocated quantity exceeds the order quantity.");
    await tx.projectPurchaseSplit.create({
      data: { lineId: line.id, companyId: a.companyId, allocations: splits },
    });
    let processed = new D(0);
    for (const split of splits) {
      const p = projects.get(split.projectId)!;
      await validateCoding(tx, p, split.category, split.taskId);
      const currency = order.currencyCode.trim();
      const fx = new D(split.exchange);
      check(currency !== p.currency || fx.eq(1), "Use exchange rate 1 for matching currencies.");
      const qty = new D(split.quantity);
      const value =
        split.tax === "Include"
          ? line.lineTotal
          : amounts(line.quantity, line.rate, line.taxPercent, line.discountPercent).taxable;
      const prorate = (q: Prisma.Decimal) => value.mul(q).div(line.quantity).mul(fx).toDecimalPlaces(2);
      const amount = prorate(processed.plus(qty)).minus(prorate(processed));
      processed = processed.plus(qty);
      if (order.status === "DRAFT") continue;
      const id = randomUUID();
      const { warning } = await post(tx, a, p, {
        kind: "Order",
        quantity: qty,
        taskId: split.taskId || null,
        category: split.category,
        description: order.poNumber,
        sourceId: order.id,
        sourceLine: id,
        requestKey: first ? requestKey : id,
        purchaseLineId: line.id,
        itemId: line.itemId,
        warehouseId: order.warehouseId,
        commitment: amount,
        details: {
          value: amount.toFixed(2),
          policy: split.policy,
          po: order.poNumber,
          poId: order.id,
          exchange: split.exchange,
          tax: split.tax,
          orderCurrency: currency,
        },
      });
      first = false;
      if (warning) warnings.add(p.code + " · " + warning);
    }
  }
  return [...warnings].join(" ");
}
export const sum = (rows: ProjectCost[], fn: (r: ProjectCost) => Prisma.Decimal) =>
  rows.reduce((n, r) => n.add(fn(r)), new D(0));
export function movementIndex(rows: ProjectCost[]) {
  const index = new Map<string, ProjectCost[]>();
  for (const r of rows)
    if (r.parentId) {
      const list = index.get(r.parentId) ?? [];
      list.push(r);
      index.set(r.parentId, list);
    }
  return index;
}
export function balance(r: ProjectCost, rows: ProjectCost[], index = movementIndex(rows)) {
  const children = index.get(r.id) ?? [];
  const restored = children
    .flatMap((c) => index.get(c.id) ?? [])
    .filter(
      (x) =>
        (r.kind === "Order" && x.kind === "Purchase return" && info(x).replacement) ||
        (r.kind === "Receive" && x.kind === "Material return"),
    );
  const value = (x: ProjectCost) => new D(info(x).value);
  return {
    remaining: r.quantity.minus(sum(children, (x) => x.quantity)).add(sum(restored, (x) => x.quantity)),
    value: value(r).minus(sum(children, value)).add(sum(restored, value)),
  };
}
