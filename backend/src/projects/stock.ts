import { randomUUID } from "node:crypto";
import { Prisma, Project, ProjectCost } from "@prisma/client";
import { z } from "zod";
import { allocateNumber } from "../documents/config";
import { check } from "./business";
import { Auth, balance, D, info, need, post, quantity, sum, validateCoding } from "./ledger";
import { today, Tx } from "./schedule";
const id = z.string().uuid();
const movement = z.object({
  action: z.enum([
    "Receive",
    "Issue",
    "Material return",
    "Purchase return",
    "Cancel",
    "Stock issue",
    "Reverse",
  ]),
  key: id,
  quantity: quantity,
  parentId: id.optional(),
  taskId: id.optional(),
  category: z.string().max(80).optional(),
  itemId: id.optional(),
  warehouseId: id.optional(),
  description: z.string().trim().min(1).max(500),
  replacement: z.boolean().default(false),
});
export async function stock(
  tx: Tx,
  a: Auth,
  projectId: string,
  item: string,
  warehouse: string,
  delta: Prisma.Decimal,
  cost: Prisma.Decimal,
  kind: string,
  source: string,
  unreserved = false,
  referenceType:"PROJECT"|"GRN"="PROJECT",
) {
  const c = a.companyId;
  const [locked] = await tx.$queryRaw<
    { quantity: Prisma.Decimal }[]
  >`SELECT quantity FROM stock_balances WHERE company_id=${c}::uuid AND item_id=${item}::uuid AND warehouse_id=${warehouse}::uuid FOR UPDATE`;
  if (delta.lt(0)) {
    const protectedQty = unreserved
      ? (
          await tx.projectCost.aggregate({
            where: { companyId: c, itemId: item, warehouseId: warehouse },
            _sum: { reserved: true },
          })
        )._sum.reserved
      : null;
    check(
      locked && locked.quantity.add(delta).gte(protectedQty ?? 0),
      "Insufficient available warehouse stock.",
      409,
    );
  }
  await tx.$executeRaw`INSERT INTO stock_balances(company_id,item_id,warehouse_id,quantity) VALUES(${c}::uuid,${item}::uuid,${warehouse}::uuid,${delta}) ON CONFLICT(company_id,item_id,warehouse_id) DO UPDATE SET quantity=stock_balances.quantity+EXCLUDED.quantity,updated_at=now()`;
  await tx.$executeRaw`INSERT INTO inventory_transactions(id,company_id,item_id,warehouse_id,quantity_delta,unit_cost,transaction_type,reference_type,reference_id,created_by)
 VALUES(${source}::uuid,${c}::uuid,${item}::uuid,${warehouse}::uuid,${delta},${cost},${kind},${referenceType},${projectId}::uuid,${a.userId}::uuid)`;
}
export async function move(tx: Tx, a: Auth, p: Project, input: unknown) {
  const v = movement.parse(input),
    q = new D(v.quantity),
    kind = v.action;
  const companyId = a.companyId,
    projectId = p.id;
  const base = { kind, quantity: q, description: v.description, requestKey: v.key };
  const eid = randomUUID();
  if (kind === "Stock issue") {
    need(a, "Inventory:create", "Inventory:view", "ProjectCosts:create");
    check(v.itemId && v.warehouseId && v.category, "Select an item, warehouse and cost category.");
    await validateCoding(tx, p, v.category, v.taskId);
    const item = await tx.item.findFirst({ where: { companyId, id: v.itemId, isActive: true } });
    check(
      item && (await tx.warehouse.findFirst({ where: { companyId, id: v.warehouseId } })),
      "Invalid stock selection.",
    );
    check(item.standardCost.gt(0), "Set a positive standard cost before issuing unallocated stock.");
    const company = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
    check(company.currencyCode.trim() === p.currency, "Project and stock currencies must match.");
    const value = item.standardCost.mul(q).toDP(2);
    await stock(
      tx,
      a,
      projectId,
      item.id,
      v.warehouseId,
      q.neg(),
      item.standardCost,
      "PROJECT_ISSUE",
      eid,
      true,
    );
    return post(tx, a, p, {
      ...base,
      itemId: item.id,
      warehouseId: v.warehouseId,
      category: v.category,
      taskId: v.taskId,
      sourceId: eid,
      sourceLine: eid,
      actual: value,
      details: { value: value.toFixed(2), policy: "Standard cost" },
    });
  }
  const rows = await tx.projectCost.findMany({ where: { companyId, projectId } });
  const r = rows.find((x) => x.id === v.parentId);
  check(r, "Select a valid posting.", 404);
  const meta = info(r),
    stocked = meta.policy === "Stock";
  const { remaining, value } = balance(r, rows);
  check(q.lte(remaining), "Quantity exceeds the remaining balance.", 409);
  const amount = q.eq(remaining) ? value : value.mul(q).div(remaining).toDP(2);
  const item = r.itemId,
    warehouse = r.warehouseId;
  const details = { ...meta, value: amount.toFixed(2), origin: r.number, replacement: false };
  const fields = {
    ...base,
    taskId: r.taskId,
    category: r.category,
    itemId: item,
    warehouseId: warehouse,
    parentId: r.id,
    purchaseLineId: r.purchaseLineId,
    sourceId: eid,
    sourceLine: eid,
    details,
  };
  if (kind === "Reverse") {
    need(a, "ProjectReversals:create");
    check(
      ["Expense", "Adjustment"].includes(r.kind) && q.eq(1),
      "Reverse an approved expense or adjustment in full.",
    );
    if (r.kind === "Expense") need(a, "Expenses:approve");
    return post(tx, a, p, { ...fields, actual: r.actual.neg(), sourceId: r.sourceId, sourceLine: r.id });
  }
  check(item, "Missing item.");
  const zero = new D(0);
  let actual = zero,
    commitment = zero,
    reserved = zero;
  if (kind === "Issue" || kind === "Material return") {
    need(a, "Inventory:create", "Inventory:view");
    check(warehouse, "Warehouse required.");
    if (kind === "Issue") {
      need(a, "ProjectCosts:create");
      check(r.kind === "Receive" && stocked, "Issue reserved stock only.");
      await stock(tx, a, projectId, item, warehouse, q.neg(), r.unitCost, "PROJECT_ISSUE", eid);
      actual = amount;
      commitment = amount.neg();
      reserved = q.neg();
    } else {
      need(a, "ProjectReversals:create");
      check(["Issue", "Stock issue"].includes(r.kind), "Return a previous material issue.");
      await stock(tx, a, projectId, item, warehouse, q, r.unitCost, "PROJECT_RETURN", eid);
      actual = amount.neg();
      if (r.kind === "Issue") {
        commitment = amount;
        reserved = q;
      }
    }
  } else {
    need(a, "Purchase:view");
    check(meta.poId && r.purchaseLineId, "Missing purchase reference.");
    const [order] = await tx.$queryRaw<
      { status: string }[]
    >`SELECT status FROM purchase_orders WHERE company_id=${companyId}::uuid AND id=${meta.poId}::uuid FOR UPDATE`;
    check(order && order.status !== "CANCELLED" && order.status !== "DRAFT", "Order unavailable.");
    if (kind === "Receive") {
      need(a, "Inventory:create", "ProjectCosts:create");
      check(r.kind === "Order", "Receive against an open order.");
      const wh = warehouse || v.warehouseId;
      check(
        wh && (await tx.warehouse.findFirst({ where: { companyId, id: wh } })),
        "Select a receiving warehouse.",
      );
      const {n,lineId}=await createReceipt(tx,a,eid,meta.poId,r.purchaseLineId,item,wh,q);
      fields.warehouseId = wh;
      fields.sourceLine = lineId;
      fields.details.receipt = n;
      if (stocked) {
        await stock(tx, a, projectId, item, wh, q, r.unitCost, "PURCHASE_RECEIPT", eid);
        reserved = q;
      } else {
        actual = amount;
        commitment = amount.neg();
      }
    } else if (kind === "Cancel") {
      need(a, "Purchase:edit", "ProjectReversals:create");
      check(r.kind === "Order", "Only unreceived quantities can be cancelled.");
      commitment = amount.neg();
    } else {
      need(a, "Inventory:create", "ProjectReversals:create", "Purchase:edit");
      check(r.kind === "Receive" && warehouse, "Return received goods only.");
      fields.details.replacement = v.replacement;
      if (stocked) {
        await stock(tx, a, projectId, item, warehouse, q.neg(), r.unitCost, "PURCHASE_RETURN", eid);
        reserved = q.neg();
        if (!v.replacement) commitment = amount.neg();
      } else {
        actual = amount.neg();
        if (v.replacement) commitment = amount;
      }
    }
  }
  const entry = await post(tx, a, p, { ...fields, actual, commitment, reserved });
  if (["Receive", "Cancel", "Purchase return"].includes(kind) && meta.poId) {
    await syncOrder(tx,companyId,meta.poId);
  }
  return entry;
}

export async function syncOrder(tx:Tx,companyId:string,poId:string){
    const zero=new D(0);
    const lines = await tx.purchaseOrderLine.findMany({
      where: { purchaseOrderId: poId },
      select: { id: true, quantity: true },
    });
    const ledger = await tx.projectCost.findMany({
      where: { companyId, purchaseLineId: { in: lines.map((l) => l.id) } },
    });
    const n = (k: string) =>
      sum(
        ledger.filter((l) => l.kind === k),
        (l) => l.quantity,
      );
    const ordered = lines.reduce((s, l) => s.add(l.quantity), zero);
    const [general]=await tx.$queryRaw<{qty:Prisma.Decimal}[]>`
      SELECT coalesce(sum(t.quantity_delta),0) qty FROM inventory_transactions t
      JOIN goods_receipts g ON g.id=t.reference_id AND g.company_id=t.company_id
      WHERE t.company_id=${companyId}::uuid AND t.reference_type='GRN' AND g.purchase_order_id=${poId}::uuid`;
    const net = n("Receive").minus(n("Purchase return")).add(general.qty);
    const closed = n("Cancel").add(
      sum(
        ledger.filter((l) => l.kind === "Purchase return" && !info(l).replacement),
        (l) => l.quantity,
      ),
    );
    const status = closed.eq(ordered)
      ? "CANCELLED"
      : net.add(closed).eq(ordered)
        ? "RECEIVED"
        : net.gt(0)
          ? "PART_RECEIVED"
          : "ORDERED";
    await tx.purchaseOrder.update({ where: { companyId, id: poId }, data: { status } });
}

export async function createReceipt(tx:Tx,a:Auth,eid:string,poId:string,line:string,item:string,wh:string,q:Prisma.Decimal){
  const companyId=a.companyId;
      const n = await allocateNumber(tx, companyId, "GRN", today(), { prefix: "GRN", padding: 6 });
      const lineId = randomUUID();
      await tx.$executeRaw`INSERT INTO goods_receipts(id,company_id,purchase_order_id,receipt_number,created_by) VALUES(${eid}::uuid,${companyId}::uuid,${poId}::uuid,${n},${a.userId}::uuid)`;
      await tx.$executeRaw`INSERT INTO goods_receipt_lines(id,goods_receipt_id,item_id,warehouse_id,received_quantity,purchase_order_line_id) VALUES(${lineId}::uuid,${eid}::uuid,${item}::uuid,${wh}::uuid,${q},${line}::uuid)`;

  return {n,lineId};
}
