import { sha256 } from "./security";
import { amounts } from "./documents/data";
import { ledger, reconcile, reservedAccounts } from "./financeLedger";
import { allocate } from "./documents/config";
import { controls,controlDetails,eligibleReviewers } from "./businessControls";
import Handlebars from "handlebars";
import { pdf } from "./documents/render";
import { Prisma, PrismaClient } from "@prisma/client";
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { check, Problem } from "./projects/business";
import { Auth, quantity, D } from "./projects/ledger";
import {
  stock,
  tracking,
  lockPosition,
  position,
  businessDate,
} from "./stockLedger";

const areas = {
  payroll:["Payroll","Attendance","Leave","Payroll"],
  workflow:["Workflow","Request","Review","Approve","Reject"],
  branches:["Branches","Branch","Access"],
  production: ["Production", "Plan", "WorkCentre", "RouteStep", "JobCard", "Release", "Issue", "CompleteJob", "Finish", "Cancel","JobWork","VendorReturn","VendorUse"],
  sales: [
    "SalesFulfillment",
    "Lead","ConvertQuote","CreditLimit","CreditNote",
    "Quote",
    "Dispatch",
    "Invoice",
    "Collect",
    "Return",
  ],
  quality: [
    "Quality",
    "Quarantine",
    "Disposition",
    "Inspect",
    "Correct",
    "Verify",
  ],
  maintenance: [
    "Maintenance",
    "Register",
    "Schedule",
    "Breakdown",
    "Spare",
    "Service",
  ],
  finance: ["Journals", "Journal", "Expense","BankMatch","GstCheck","CloseYear"],
};
const areaKey = z.enum([
  "payroll","workflow","branches",
  "production",
  "sales",
  "quality",
  "maintenance",
  "finance",
]);
type Area = z.infer<typeof areaKey>;
const id = z.string().uuid().toLowerCase(),
  date = z.string().date(),
  note = z.string().trim().min(1).max(500);
const money = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,2})?$/)
  .refine((v) => new D(v).gt(0));
const loss = quantity.or(z.literal("0"));
const account = z.string().trim().min(1).max(80).toUpperCase();
const base = z
  .object({
    request: id,
    reference: z.string().trim().min(1).max(40).toUpperCase(),
  })
  .strict();
const linked = base.extend({ parent: id });
const accountClass = z.enum([
  "Asset",
  "Liability",
  "Equity",
  "Income",
  "Expense",
]);
const minutes = z.string().regex(/^[1-9]\d{0,3}$/).refine(v => Number(v) <= 1440);
const command = z.discriminatedUnion("action", [
  base.extend({action:z.literal("JobWork"),supplier:id,item:id,warehouse:id,quantity,due:date,description:note}),
  linked.extend({action:z.literal("VendorReturn"),quantity,description:note}),
  linked.extend({action:z.literal("VendorUse"),quantity,description:note}),
  base.extend({action:z.literal("BankMatch"),collection:id,statementAmount:money,date}),
  base.extend({action:z.literal("GstCheck"),month:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),declared:money.or(z.literal("0"))}),
  base.extend({action:z.literal("CloseYear"),date}),
  base.extend({action:z.literal("Lead"),customer:note,description:note,due:date}),
  linked.extend({action:z.literal("ConvertQuote"),customerId:id,item:id,quantity,rate:money,
    taxPercent:z.string().regex(/^\d{1,3}(\.\d{1,3})?$/).refine(v=>Number(v)<=100)}),
  base.extend({action:z.literal("CreditLimit"),customerId:id,limit:money.or(z.literal("0"))}),
  linked.extend({action:z.literal("CreditNote"),amount:money,description:note}),
  base.extend({ action: z.literal("WorkCentre"), description: note, capacity: minutes }),
  linked.extend({ action: z.literal("RouteStep"), description: note, minutes }),
  linked.extend({ action: z.literal("JobCard"), step: id, due: date, operator: note }),
  linked.extend({ action: z.literal("CompleteJob"), actualMinutes: minutes, description: note }),
  base.extend({
    action: z.literal("Plan"),
    product: id,
    materials: z
      .array(z.object({ item: id, quantity }))
      .min(1)
      .max(50),
    quantity,
    start: date,
    end: date,
    routing: note,
  }),
  linked.extend({ action: z.literal("Release") }),
  linked.extend({ action: z.literal("Cancel") }),
  linked.extend({ action: z.literal("Issue"), warehouse: id, picks:z.record(id,tracking).optional() }),
  linked.extend({
    action: z.literal("Finish"),
    picks:z.record(id,tracking).optional(),
    output:tracking.optional(),
    warehouse: id,
    processed: quantity.optional(),
    rejects: loss,
    waste: loss,
  }),
  base.extend({
    action: z.literal("Quote"),
    lead:id.optional(),
    customer: note,
    description: note,
    amount: money,
    validUntil: date,
  }),
  base.extend({
    action: z.literal("Dispatch"),
    picks:z.record(id,tracking).optional(),
    order: id,
    warehouse: id,
    lines: z
      .array(z.object({ line: id, quantity }).strict())
      .min(1)
      .max(500)
      .optional(),
  }),
  linked.extend({ action: z.literal("Return"), description: note }),
  linked.extend({ action: z.literal("Invoice") }),
  linked.extend({ action: z.literal("Collect"), amount: money }),
  base.extend({
    action: z.literal("Inspect"),
    stage: z.enum(["Incoming", "In process", "Final"]),
    item: id,
    batch: note,
    result: z.enum(["Pass", "Fail"]),
    description: note,
  }),

  base.extend({
    action: z.literal("Quarantine"),
    item: id,
    warehouse: id,
    held: quantity,
    lot: tracking.shape.lot,
    serial: tracking.shape.serial,
    expiry: tracking.shape.expiry,
    stage: z.enum(["Incoming", "In process", "Final"]),
    result: z.enum(["Pass", "Fail"]),
    description: note,
  }),
  linked.extend({
    action: z.literal("Disposition"),
    decision: z.enum(["Release", "Scrap"]),
    description: note,
  }),
  linked.extend({
    action: z.literal("Correct"),
    description: note,
    rootCause: note.optional(),
    prevention: note.optional(),
  }),
  linked.extend({ action: z.literal("Verify"), description: note }),
  base.extend({
    action: z.literal("Register"),
    equipment: note,
    location: note,
  }),
  linked.extend({
    action: z.literal("Schedule"),
    interval:z.string().regex(/^[1-9]\d{0,2}$/).optional(),
    due: date,
    description: note,
  }),
  linked.extend({
    action: z.literal("Spare"),
    item: id,
    warehouse: id,
    quantity,
  }),
  linked.extend({ action: z.literal("Breakdown"), description: note }),
  linked.extend({
    action: z.literal("Service"),
    downtime:z.string().regex(/^\d{1,7}$/).optional(),
    description: note,
    technician: note,
  }),
  base.extend({
    action: z.literal("Journal"),
    date,
    debit: account,
    debitClass: accountClass,
    creditClass: accountClass,
    credit: account,
    amount: money,
    description: note,
  }),
  base.extend({
    action: z.literal("Expense"),
    date,
    category: account,
    creditClass: accountClass,
    credit: account,
    amount: money,
    description: note,
  }),
]);
type Command = z.infer<typeof command>|z.infer<typeof controls>;
type Tx = Prisma.TransactionClient;
type EventRow = {
  id: string;
  action: string;
  reference: string;
  details: Record<string, string>;
  actor: string;
};
export async function operationsReady(db: Tx) {
  return (
    await db.$queryRaw<
      { ok: boolean }[]
    >`SELECT to_regclass('public.branch_location') IS NOT NULL ok`
  )[0].ok;
}
async function post(tx: Tx, a: Auth, area: Area, x: Command) {
  const c = a.companyId;
  // Serialize changes to each company's workflow, including duplicate submissions.
  await tx.$queryRaw`SELECT 1 FROM companies WHERE id=${c}::uuid FOR UPDATE`;
  const [existing] = await tx.$queryRaw<
    { same: boolean }[]
  >`SELECT (actor=${a.userId}::uuid AND area=${area} AND request_hash=${sha256(JSON.stringify(x))}) AS same FROM operating_events WHERE company_id=${c}::uuid AND id=${x.request}::uuid`;
  if (existing) {
    check(existing.same, "Request key already used.", 409);
    return;
  }
  const extra: Record<string, string> = {};
  if(x.action==="Attendance"||x.action==="Leave"||x.action==="Payroll"||
    x.action==="Request"||x.action==="Review"||x.action==="Approve"||x.action==="Reject"||
    x.action==="Branch"||x.action==="Access"){
    const details={...x,...await controlDetails(tx,a,x,area)};
    await tx.$executeRaw`INSERT INTO operating_events(id,request_hash,company_id,area,action,reference,details,actor,created_at)
      VALUES(${x.request}::uuid,${sha256(JSON.stringify(x))},${c}::uuid,${area},${x.action},${x.reference},${JSON.stringify(details)}::jsonb,${a.userId}::uuid,clock_timestamp())`;
    return;
  }
  if(["CreditLimit","CreditNote","CloseYear"].includes(x.action))
    check(a.moduleAdmin,"Company administration required.",403);
  if(x.action==="Journal"||x.action==="Expense"){
    check(x.date>(await ledger(tx,c)).through,"This period is closed.",409);
    check(![x.action==="Expense"?x.category:x.debit,x.credit].some(v=>reservedAccounts.includes(v)),"Reserved ledger account.");
  }
  if(x.action==="BankMatch"||x.action==="GstCheck"||x.action==="CloseYear")
    Object.assign(extra,await reconcile(tx,c,x));
  if(["Collect","Invoice","CreditNote"].includes(x.action)) extra.date=await businessDate(tx,c);
  const warehouse = async (w: string) => {
    check(
      a.enabledModules.includes("inventory") &&
        a.permissions.has("Inventory:view") &&
        a.permissions.has("Inventory:create"),
      "Inventory access required.",
      403,
    );
    check(
      await tx.warehouse.findFirst({ where: { companyId: c, id: w } }),
      "Select a company warehouse.",
    );
  };
  const item = async (i: string) => {
    const row = await tx.item.findFirst({
      where: { companyId: c, id: i, isActive: true },
    });
    check(row, "Select an active company item.");
    return row;
  };
  if(x.action==="JobWork"){
    await warehouse(x.warehouse);
    const vendor=await tx.supplier.findFirst({where:{id:x.supplier,companyId:c,isActive:true}});
    check(vendor,"Choose an active supplier.");
    const material=await item(x.item);
    Object.assign(extra,{vendor:vendor.name,material:material.name,unitCost:material.standardCost.toString()});
    await stock(tx,a,x.request,x.item,x.warehouse,new D(x.quantity).neg(),material.standardCost,"MATERIAL_ISSUE",randomUUID(),true,"PRODUCTION");
  }
  if(x.action==="CreditLimit"){
    const buyer=await tx.customer.findFirst({where:{id:x.customerId,companyId:c,isActive:true}});
    check(buyer,"Select an active customer.");
    extra.customer=buyer.name;
  }
  if(x.action==="Quote"&&x.lead){
    const [lead]=await tx.$queryRaw<EventRow[]>`SELECT * FROM operating_events WHERE company_id=${c}::uuid AND area='sales' AND action='Lead' AND id=${x.lead}::uuid`;
    check(lead&&lead.details.customer===x.customer,"Choose a matching lead.");
    extra.source=lead.reference;
  }
  if (x.action === "Plan") {
    check(x.end >= x.start, "End date must follow start.");
    check(
      new Set(x.materials.map((m) => m.item)).size === x.materials.length,
      "Combine duplicate materials.",
    );
    extra.productName = (await item(x.product)).name;
    const [bom] = await tx.$queryRaw<
      { id: string }[]
    >`INSERT INTO bom_headers(company_id,product_item_id,version_no,output_quantity)
 SELECT ${c}::uuid,${x.product}::uuid,coalesce(max(version_no),0)+1,${x.quantity}::numeric FROM bom_headers WHERE company_id=${c}::uuid AND product_item_id=${x.product}::uuid RETURNING id`;
    await tx.$executeRaw`INSERT INTO production_orders(id,company_id,order_number,bom_id,product_item_id,planned_quantity,planned_start,planned_end,created_by)
 VALUES(${x.request}::uuid,${c}::uuid,${x.reference},${bom.id}::uuid,${x.product}::uuid,${x.quantity}::numeric,${x.start}::date,${x.end}::date,${a.userId}::uuid)`;
    for (const m of x.materials) {
      check(m.item !== x.product, "Output cannot be a component.");
      await item(m.item);
      await tx.$executeRaw`INSERT INTO bom_lines(bom_id,material_item_id,quantity) VALUES(${bom.id}::uuid,${m.item}::uuid,${m.quantity}::numeric)`;
      await tx.$executeRaw`INSERT INTO production_materials(production_order_id,material_item_id,planned_quantity) VALUES(${x.request}::uuid,${m.item}::uuid,${m.quantity}::numeric)`;
    }
  }
  if (x.action === "Quarantine") {
    await warehouse(x.warehouse);
    const i = await item(x.item);
    await lockPosition(tx, c, x.item, x.warehouse);
    const bucket = await position(tx, c, x.item, x.warehouse, x);
    check(
      bucket.expiry === x.expiry && bucket.free.gte(x.held),
      "Insufficient free stock in this location or lot.",
      409,
    );
    check(
      !x.serial || new D(x.held).eq(1),
      "Hold one serialized item at a time.",
    );
    extra.itemName = i.name;
  }
  if (x.action === "Inspect") extra.itemName = (await item(x.item)).name;
  if (x.action === "Journal" || x.action === "Expense") {
    extra.debit = x.action === "Journal" ? x.debit : x.category;
    check(extra.debit !== x.credit, "Use different accounts.");
    extra.debitClass = x.action === "Expense" ? "Expense" : x.debitClass;
    for (const [name, kind] of [
      [extra.debit, extra.debitClass],
      [x.credit, x.creditClass],
    ]) {
      const mismatch = await tx.$queryRaw<
        unknown[]
      >`SELECT 1 FROM operating_events WHERE company_id=${c}::uuid AND area='finance' AND
       ((details->>'debit'=${name} AND details->>'debitClass'<>${kind}) OR (details->>'credit'=${name} AND details->>'creditClass'<>${kind})) LIMIT 1`;
      check(
        !mismatch.length,
        "Account classification conflicts with ledger history.",
        409,
      );
    }
    if (x.action === "Expense")
      await tx.$executeRaw`INSERT INTO expenses(id,company_id,expense_date,category,description,amount,created_by)
 VALUES(${x.request}::uuid,${c}::uuid,${x.date}::date,${x.category},${x.description},${x.amount}::numeric,${a.userId}::uuid)`;
  }
  if (x.action === "Dispatch" || x.action === "Quote") {
    const co = await tx.company.findUniqueOrThrow({ where: { id: c } });
    extra.company = co.name;
    extra.address = co.address ?? "";
    extra.currency = co.currencyCode;
  }
  if (x.action === "Dispatch") {
    await warehouse(x.warehouse);
    const order = await tx.salesOrder.findFirst({
      where: { companyId: c, id: x.order, status: "ORDERED" },
      include: {
        lines: { include: { item: { include: { unit: true } } } },
        customer: true,
      },
    });
    check(order?.lines.length, "Select a confirmed sales order.");
    const open = await tx.$queryRaw<
      { line_id: string; remaining: Prisma.Decimal }[]
    >`SELECT line_id,remaining FROM sales_dispatch_remaining WHERE company_id=${c}::uuid AND order_id=${order.id}::uuid`;
    const requested = new Map(x.lines?.map((l) => [l.line, new D(l.quantity)]));
    check(
      !x.lines || requested.size === x.lines.length,
      "Duplicate sales line.",
    );
    const lines = order.lines.flatMap((l) => {
      const remaining = open.find((r) => r.line_id === l.id)?.remaining;
      check(remaining, "Order balance unavailable.", 409);
      const qty = x.lines ? requested.get(l.id) : remaining;
      if (!qty || qty.isZero()) return [];
      check(qty.lte(remaining), "Dispatch exceeds remaining quantity.", 409);
      // Difference cumulative rounded totals so splitting never adds extra cents.
      const sent = l.quantity.sub(remaining);
      const before = amounts(sent, l.rate, l.taxPercent),
        after = amounts(sent.add(qty), l.rate, l.taxPercent);
      return [
        {
          ...l,
          quantity: qty,
          tax: after.tax.sub(before.tax),
          lineTotal: after.total.sub(before.total),
        },
      ];
    });
    check(
      lines.length && (!x.lines || lines.length === requested.size),
      "Select outstanding lines from this order.",
      409,
    );
    extra.orderNumber = order.orderNumber;
    extra.customerId=order.customerId;
    extra.customer = order.customer.name;
    extra.shipment = x.request;
    extra.taxAmount = lines
      .reduce((sum, l) => sum.add(l.tax), new D(0))
      .toFixed(2);
    extra.snapshot = JSON.stringify(
      lines.map((l) => ({
        lineId: l.id,
        name: l.item.itemCode + " - " + l.item.name,
        unit: l.item.unit.code,
        quantity: l.quantity.toString(),
        rate: l.rate.toString(),
        tax: l.taxPercent.toString(),
        total: l.lineTotal.toFixed(2),
      })),
    );
    extra.amount = lines
      .reduce((sum, l) => sum.add(l.lineTotal), new D(0))
      .toFixed(2);
    const [limit]=await tx.$queryRaw<{cap:string}[]>`SELECT details->>'limit' cap FROM operating_events WHERE company_id=${c}::uuid
      AND area='sales' AND action='CreditLimit' AND details->>'customerId'=${order.customerId} ORDER BY created_at DESC,id DESC LIMIT 1`;
    if(limit){
      const [exposure]=await tx.$queryRaw<{total:Prisma.Decimal}[]>`SELECT coalesce(sum((d.details->>'amount')::numeric-
        coalesce((SELECT sum((p.details->>'amount')::numeric) FROM operating_events p WHERE p.company_id=d.company_id AND p.area='sales'
          AND p.action IN ('CreditNote','Collect') AND p.details->>'parent'=i.id::text),0)),0) total
        FROM operating_events d JOIN sales_orders o ON o.company_id=d.company_id AND o.id::text=d.details->>'order'
        LEFT JOIN operating_events i ON i.company_id=d.company_id AND i.area='sales' AND i.details->>'parent'=d.id::text AND i.action IN ('Invoice','Return')
        WHERE d.company_id=${c}::uuid AND d.area='sales' AND d.action='Dispatch' AND o.customer_id=${order.customerId}::uuid AND i.action IS DISTINCT FROM 'Return'`;
      check(exposure.total.add(order.customer.openingBalance).add(extra.amount).lte(limit.cap),"Customer credit limit exceeded.",409);
    }
    check(!x.picks || Object.keys(x.picks).every(k => lines.some(l => l.id===k)), "Unknown shipment pick.");
    for (const l of lines)
      await stock(
        tx,
        a,
        x.request,
        l.itemId,
        x.warehouse,
        l.quantity.neg(),
        (await item(l.itemId)).standardCost,
        "SALES_DISPATCH",
        randomUUID(),
        true,
        "SALES",
        x.picks?.[l.id],
      );
  }
  if ("parent" in x) {
    const [p] = await tx.$queryRaw<
      EventRow[]
    >`SELECT * FROM operating_events WHERE company_id=${c}::uuid AND area=${area} AND id=${x.parent}::uuid`;
    check(p, "Source record unavailable.", 404);
    extra.source = p.reference;
    const children = await tx.$queryRaw<
      EventRow[]
    >`SELECT * FROM operating_events WHERE company_id=${c}::uuid AND area=${area} AND details->>'parent'=${p.id}`;
    const valid = (...actions: string[]) =>
      check(actions.includes(p.action), "Invalid source.");
    if (
      !["Schedule", "Breakdown", "Spare", "Collect", "Finish", "RouteStep", "JobCard","VendorReturn","VendorUse","CreditNote"].includes(
        x.action,
      )
    )
      check(
        !children.some((r) => r.action === x.action),
        "Already posted.",
        409,
      );
    switch (x.action) {
      case "VendorReturn":
      case "VendorUse":{
        valid("JobWork");
        await warehouse(p.details.warehouse);
        const left=children.reduce((n,r)=>n.sub(r.details.quantity),new D(p.details.quantity)).sub(x.quantity);
        check(left.gte(0),"Quantity exceeds vendor balance.",409);
        extra.remaining=left.toString();
        if(x.action==="VendorReturn") await stock(tx,a,p.id,p.details.item,p.details.warehouse,new D(x.quantity),
          new D(p.details.unitCost),"MATERIAL_RECEIPT",randomUUID(),true,"PRODUCTION");
        break;
      }
      case "ConvertQuote":{
        valid("Quote");
        check(a.permissions.has("Sales:create"),"Sales creation permission required.",403);
        const buyer=await tx.customer.findFirst({where:{companyId:c,id:x.customerId,isActive:true}});
        check(buyer&&buyer.name.trim().toLowerCase()===p.details.customer.trim().toLowerCase(),"Customer must match the quote.");
        await item(x.item);
        const day=await businessDate(tx,c);
        check(day<=p.details.validUntil,"Quote expired.",409);
        const total=amounts(new D(x.quantity),new D(x.rate),new D(x.taxPercent)).total;
        check(total.eq(p.details.amount),"Line total including tax must match the quote.");
        const order=await tx.salesOrder.create({data:{companyId:c,customerId:buyer.id,orderNumber:await allocate(tx,c,"SO",day),
          orderDate:new Date(day+"T00:00:00Z"),status:"DRAFT",notes:"Quote "+p.reference,
          lines:{create:{itemId:x.item,quantity:x.quantity,rate:x.rate,taxPercent:x.taxPercent,lineTotal:total}}}});
        extra.orderNumber=order.orderNumber;
        break;
      }
      case "RouteStep":
        valid("WorkCentre");
        check(Number(x.minutes) <= Number(p.details.capacity), "Step exceeds daily capacity.");
        break;
      case "JobCard": {
        valid("Plan");
        check(!children.some(r => ["Cancel", "Release"].includes(r.action)), "Schedule draft orders only.", 409);
        const jobs = children.filter(r => r.action === "JobCard");
        check(x.due >= p.details.start && x.due <= p.details.end &&
          jobs.every(j => j.details.due <= x.due), "Schedule in route order within the plan dates.");
        const [step] = await tx.$queryRaw<EventRow[]>`SELECT * FROM operating_events
          WHERE company_id=${c}::uuid AND area='production' AND action='RouteStep' AND id=${x.step}::uuid`;
        check(step, "Select a company route step.");
        const [centre] = await tx.$queryRaw<EventRow[]>`SELECT * FROM operating_events
          WHERE company_id=${c}::uuid AND area='production' AND action='WorkCentre' AND id=${step.details.parent}::uuid`;
        check(centre, "Work centre unavailable.");
        const [load] = await tx.$queryRaw<{used:number}[]>`SELECT coalesce(sum((j.details->>'minutes')::int),0)::int used
          FROM operating_events j JOIN production_orders o ON o.company_id=j.company_id AND o.id::text=j.details->>'parent'
          WHERE j.company_id=${c}::uuid AND j.area='production' AND j.action='JobCard'
          AND j.details->>'centre'=${centre.reference} AND j.details->>'due'=${x.due} AND o.status <> 'CANCELLED'`;
        check(load.used + Number(step.details.minutes) <= Number(centre.details.capacity), "Daily work centre capacity exceeded.", 409);
        Object.assign(extra, { centre: centre.reference, operation: step.details.description,
          minutes: step.details.minutes, sequence: String(jobs.length + 1) });
        break;
      }
      case "CompleteJob": {
        valid("JobCard");
        const route = await tx.$queryRaw<EventRow[]>`SELECT * FROM operating_events WHERE company_id=${c}::uuid
          AND area='production' AND details->>'parent'=${p.details.parent}`;
        check(route.some(r => r.action === "Release") && !route.some(r => r.action === "Cancel"),
          "Release the order before completing jobs.", 409);
        const prior = route.filter(j => j.action === "JobCard" && Number(j.details.sequence) < Number(p.details.sequence));
        if (prior.length) {
          const completed = await tx.$queryRaw<unknown[]>`SELECT DISTINCT details->>'parent' FROM operating_events
            WHERE company_id=${c}::uuid AND area='production' AND action='CompleteJob'
            AND details->>'parent' IN (${Prisma.join(prior.map(j => j.id))})`;
          check(completed.length === prior.length, "Complete earlier jobs first.", 409);
        }
        break;
      }
      case "Schedule":
      case "Breakdown":
        valid("Register");
        break;
      case "Spare": {
        valid("Schedule", "Breakdown");
        check(
          !children.some((r) => r.action === "Service"),
          "Service already closed.",
          409,
        );
        await warehouse(x.warehouse);
        const part = await item(x.item);
        extra.itemName = part.name;
        extra.cost = part.standardCost.mul(x.quantity).toString();
        await stock(
          tx,
          a,
          p.id,
          part.id,
          x.warehouse,
          new D(x.quantity).neg(),
          part.standardCost,
          "MATERIAL_ISSUE",
          randomUUID(),
          true,
          "MAINTENANCE",
        );
        break;
      }
      case "Service":
        valid("Schedule", "Breakdown");
        extra.equipment=p.details.source;
        if(p.details.interval){
          const next=new Date(p.details.due+"T00:00:00Z");
          next.setUTCDate(next.getUTCDate()+Number(p.details.interval));
          const request=randomUUID(), due=next.toISOString().slice(0,10);
          const scheduled={...p.details,request,reference:request,due};
          await tx.$executeRaw`INSERT INTO operating_events(id,request_hash,company_id,area,action,reference,details,actor)
            VALUES(${request}::uuid,${sha256(JSON.stringify(scheduled))},${c}::uuid,'maintenance','Schedule',${request},${JSON.stringify(scheduled)}::jsonb,${a.userId}::uuid)`;
          extra.nextDue=due;
        }
        break;
      case "Disposition": {
        valid("Quarantine");
        check(
          a.permissions.has("Quality:approve") && a.userId !== p.actor,
          "An independent quality approver is required.",
          403,
        );
        const q = p.details;
        await warehouse(q.warehouse);
        await lockPosition(tx, c, q.item, q.warehouse);
        if (x.decision === "Release") {
          check(
            !q.expiry || q.expiry >= (await businessDate(tx, c)),
            "Expired stock cannot be released.",
            409,
          );
          if (q.result === "Fail") {
            const correction = children.find((r) => r.action === "Correct");
            check(
              correction && correction.actor !== a.userId,
              "Independent release requires corrective action.",
              409,
            );
            const verified = await tx.$queryRaw<
              unknown[]
            >`SELECT 1 FROM operating_events WHERE company_id=${c}::uuid AND area='quality' AND action='Verify' AND details->>'parent'=${correction.id}`;
            check(
              verified.length,
              "Verify corrective action before release.",
              409,
            );
          }
        } else {
          check(
            q.result === "Fail" ||
              (q.expiry && q.expiry < (await businessDate(tx, c))),
            "Only failed or expired stock can be scrapped.",
            409,
          );
        }
        extra.itemName = q.itemName;
        extra.held = q.held;
        break;
      }
      case "Correct":
        valid("Inspect", "Quarantine");
        if (p.action === "Quarantine") {
          check(
            !children.some((r) => r.action === "Disposition"),
            "Hold already closed.",
            409,
          );
          check(
            x.rootCause && x.prevention,
            "Enter the root cause and preventive action.",
          );
        }
        check(
          p.details.result === "Fail",
          "Only failed inspections need correction.",
        );
        break;
      case "Verify":
        valid("Correct");
        check(
          a.permissions.has("Quality:approve"),
          "Quality approval required.",
          403,
        );
        check(
          p.actor !== a.userId,
          "Another user must verify the correction.",
          403,
        );
        break;
      case "Invoice":
      case "Return": {
        valid("Dispatch");
        check(!children.length, "Already invoiced or returned.", 409);
        extra.amount = p.details.amount;
        extra.customer = p.details.customer;
        if (x.action === "Invoice")
          for (const k of [
            "taxAmount",
            "snapshot",
            "company",
            "address",
            "currency",
            "orderNumber",
          ])
            extra[k] = p.details[k];
        if (x.action === "Return") {
          await warehouse(p.details.warehouse);
          const lines = await tx.$queryRaw<
            {
              item_id: string;
              quantity_delta: Prisma.Decimal;
              unit_cost: Prisma.Decimal;
              lot:string; serial:string; expiry:string|null;
            }[]
          >`SELECT item_id,quantity_delta,unit_cost,lot_code lot,serial_code serial,expiry::text expiry FROM inventory_transactions WHERE company_id=${c}::uuid AND reference_type='SALES' AND reference_id=${p.details.shipment ?? p.details.order}::uuid AND transaction_type='SALES_DISPATCH'`;
          check(lines.length, "Dispatch movements missing.");
          for (const l of lines)
            await stock(
              tx,
              a,
              p.details.shipment ?? p.details.order,
              l.item_id,
              p.details.warehouse,
              l.quantity_delta.neg(),
              l.unit_cost,
              "SALES_RETURN",
              randomUUID(),
              true,
              "SALES",
              {lot:l.lot,serial:l.serial,expiry:l.expiry},
            );
        }
        break;
      }
      case "CreditNote":
      case "Collect": {
        valid("Invoice");
        const balance = children
          .reduce(
            (sum, r) => sum.sub(r.details.amount),
            new D(p.details.amount),
          )
          .sub(x.amount);
        check(balance.gte(0), "Payment exceeds outstanding balance.", 409);
        if(x.action==="CreditNote"){
          const credits=children.filter(r=>r.action==="CreditNote");
          const credited=credits.reduce((s,r)=>s.add(r.details.amount),new D(x.amount));
          const priorTax=credits.reduce((s,r)=>s.add(r.details.taxAmount),new D(0));
          extra.taxAmount=credited.mul(p.details.taxAmount||0).div(p.details.amount).toDecimalPlaces(2).sub(priorTax).toFixed(2);
        }
        extra.balance = balance.toFixed(2);
        break;
      }
      default: {
        valid("Plan");
        const [o] = await tx.$queryRaw<
          { status: string }[]
        >`SELECT status FROM production_orders WHERE company_id=${c}::uuid AND id=${p.id}::uuid FOR UPDATE`;
        const settings = Object.fromEntries(
          (
            await tx.applicationSetting.findMany({
              where: { companyId: c, category: "production" },
            })
          ).map((s) => [s.key, s.value]),
        );
        const backflush = settings.issuePolicy === "backflush";
        const jobs = children.filter(j => j.action === "JobCard");
        if (jobs.length && (x.action === "Finish" || x.action === "Cancel")) {
          const done = await tx.$queryRaw<unknown[]>`SELECT DISTINCT details->>'parent' FROM operating_events
            WHERE company_id=${c}::uuid AND area='production' AND action='CompleteJob'
            AND details->>'parent' IN (${Prisma.join(jobs.map(j => j.id))})`;
          check(x.action === "Finish" ? done.length === jobs.length : !done.length,
            "Complete all jobs before finishing. Orders with completed jobs cannot be cancelled.", 409);
        }
        if (x.action === "Release" && settings.approvalRequired)
          check(
            a.permissions.has("Production:approve") && p.actor !== a.userId,
            "Independent production approval required.",
            403,
          );
        const required =
          x.action === "Release"
            ? ["DRAFT"]
            : x.action === "Cancel"
              ? ["DRAFT", "RELEASED"]
              : x.action === "Issue"
                ? backflush
                  ? []
                  : ["RELEASED"]
                : ["IN_PROGRESS", ...(backflush ? ["RELEASED"] : [])];
        check(
          o && required.includes(o.status),
          "Check order status and material issue policy.",
          409,
        );
        if (x.action === "Issue" || x.action === "Finish") {
          await warehouse(x.warehouse);
          const manual = children.find((r) => r.action === "Issue");
          const prior = children
            .filter((r) => r.action === "Finish")
            .reduce(
              (n, r) => n.add(r.details.processed ?? p.details.quantity),
              new D(0),
            );
          const planned = new D(p.details.quantity);
          const qty =
            x.action === "Finish"
              ? new D(x.processed ?? planned.sub(prior))
              : planned;
          const cumulative = prior.add(qty);
          check(
            qty.gt(0) && cumulative.lte(planned),
            "Quantity exceeds unfinished batch.",
            409,
          );
          const rows = await tx.$queryRaw<
            {
              id: string;
              material_item_id: string;
              planned_quantity: Prisma.Decimal;
              issued_quantity: Prisma.Decimal;
              consumed_quantity: Prisma.Decimal;
            }[]
          >`SELECT * FROM production_materials WHERE production_order_id=${p.id}::uuid ORDER BY material_item_id FOR UPDATE`;
          check(rows.length, "Materials missing.");
          const unused = new Set(Object.keys(x.picks ?? {}));
          let cost = new D(0);
          for (const m of rows) {
            const target = m.planned_quantity
              .mul(cumulative)
              .div(planned)
              .toDecimalPlaces(3);
            const issue = target.sub(m.issued_quantity);
            if (issue.gt(0)) {
              unused.delete(m.material_item_id);
              const i = await item(m.material_item_id);
              cost = cost.add(i.standardCost.mul(issue));
              await stock(
                tx,
                a,
                p.id,
                i.id,
                x.warehouse,
                issue.neg(),
                i.standardCost,
                "PRODUCTION_ISSUE",
                randomUUID(),
                true,
                "PRODUCTION",
                x.picks?.[i.id],
              );
            }
            const consumed =
              x.action === "Finish" ? target : m.consumed_quantity;
            await tx.$executeRaw`UPDATE production_materials SET issued_quantity=greatest(issued_quantity,${target}),consumed_quantity=${consumed} WHERE id=${m.id}::uuid`;
          }
          check(!unused.size, "Select tracking only for components issued now.");
          if (manual) {
            const full = new D(manual.details.cost);
            const allocated = (n: Prisma.Decimal) =>
              full.mul(n).div(planned).toDecimalPlaces(7);
            cost = allocated(cumulative).sub(allocated(prior));
          }
          extra.cost = cost.toString();
          if (x.action === "Finish") {
            const good = qty.sub(x.rejects).sub(x.waste);
            check(good.gte(0), "Loss exceeds processed quantity.");
            check(!x.output || good.gt(0), "Tracked output requires good stock.");
            extra.good = good.toString();
            extra.processed = qty.toString();
            extra.remaining = planned.sub(cumulative).toString();
            if (good.gt(0))
              await stock(
                tx,
                a,
                p.id,
                (await item(p.details.product)).id,
                x.warehouse,
                good,
                cost.div(good).toDecimalPlaces(4),
                "PRODUCTION_OUTPUT",
                randomUUID(),
                true,
                "PRODUCTION",
                x.output,
              );
            await tx.$executeRaw`INSERT INTO production_outputs(production_order_id,good_quantity,rejected_quantity,wastage_quantity) VALUES(${p.id}::uuid,${good},${x.rejects}::numeric,${x.waste}::numeric)`;
          }
        }
        const status = {
          Release: "RELEASED",
          Issue: "IN_PROGRESS",
          Finish: extra.remaining === "0" ? "COMPLETED" : "IN_PROGRESS",
          Cancel: "CANCELLED",
        }[x.action];
        await tx.$executeRaw`UPDATE production_orders SET status=${status} WHERE id=${p.id}::uuid AND company_id=${c}::uuid`;
      }
    }
  }
  await tx.$executeRaw`INSERT INTO operating_events(id,request_hash,company_id,area,action,reference,details,actor) VALUES(${x.request}::uuid,${sha256(JSON.stringify(x))},${c}::uuid,${area},${x.action},${x.reference},${JSON.stringify({ ...x, ...extra })}::jsonb,${a.userId}::uuid)`;
  // Closing the hold makes exactly this quantity free in the view. Scrap it in the same transaction.
  if (x.action === "Disposition" && x.decision === "Scrap") {
    const [hold] = await tx.$queryRaw<
      EventRow[]
    >`SELECT details FROM operating_events WHERE id=${x.parent}::uuid AND company_id=${c}::uuid`;
    const q = hold.details;
    const material = await tx.item.findFirstOrThrow({
      where: { companyId: c, id: q.item },
    });
    await stock(
      tx,
      a,
      x.parent,
      q.item,
      q.warehouse,
      new D(q.held).neg(),
      material.standardCost,
      "STOCK_ADJUSTMENT",
      randomUUID(),
      true,
      "QUALITY",
      { lot: q.lot, serial: q.serial, expiry: q.expiry || null },
    );
  }
}

export function operations(db: PrismaClient) {
  const router = Router();
  router.get("/sales/:id/pdf", async (req, res) => {
    const a = req.smartbizAuth!;
    if (
      !a.enabledModules.includes("sales") ||
      ![
        "Sales:view",
        "SalesFulfillment:view",
        "SalesFulfillment:export",
        "Documents:download",
      ].every((g) => a.permissions.has(g))
    )
      return res.status(403).json({ error: "Document access denied." });
    if (!id.safeParse(req.params.id).success) return res.sendStatus(400);
    try {
      const [e] = await db.$queryRaw<
        (EventRow & { created_at: Date })[]
      >`SELECT * FROM operating_events WHERE company_id=${a.companyId}::uuid AND area='sales' AND id=${req.params.id}::uuid AND action IN ('Quote','Dispatch','Invoice')`;
      if (!e) return res.sendStatus(404);
      const d = e.details;
      const title =
        e.action === "Quote"
          ? "Quotation"
          : e.action === "Dispatch"
            ? "Delivery challan"
            : "Invoice summary";
      const html =
        Handlebars.compile(`<!doctype html><meta charset="utf-8"><style>
 @page{size:A4;margin:18mm 14mm 22mm}body{font:14px Arial;color:#152b43}h1{color:#12576b}table{border-collapse:collapse;width:100%;margin:24px 0}td,th{padding:10px;text-align:right;border-bottom:1px solid #cad8e3}td:first-child,th:first-child{text-align:left}th{background:#e4f0f5}tr{break-inside:avoid}p,td{overflow-wrap:anywhere}</style>
 <h2>{{company}}</h2><p>{{address}}</p><h1>{{title}} &middot; {{reference}}</h1>
 <p>{{date}} &nbsp; {{#if orderNumber}}Sales order {{orderNumber}}{{/if}}</p><h3>{{customer}}</h3>
 {{#if validUntil}}<p>Valid through {{validUntil}}</p><p>{{description}}</p>{{/if}}
 {{#if lines}}<table><thead><tr><th>Item</th><th>Quantity</th>{{#unless delivery}}<th>Rate</th><th>Tax %</th><th>Total</th>{{/unless}}</tr></thead>
 <tbody>{{#each lines}}<tr><td>{{name}}</td><td>{{quantity}} {{unit}}</td>{{#unless ../delivery}}<td>{{rate}}</td><td>{{tax}}</td><td>{{total}}</td>{{/unless}}</tr>{{/each}}</tbody></table>{{/if}}
 {{#if delivery}}<p>Received by ______________________ &nbsp; Date ____________</p>{{else}}<h3>Total {{amount}} {{currency}}</h3>{{/if}}
 {{#if invoice}}<p>Internal billing summary. Not a statutory tax invoice.</p>{{/if}}`)(
          {
            ...d,
            title,
            date: e.created_at.toISOString().slice(0, 10),
            delivery: e.action === "Dispatch",
            invoice: e.action === "Invoice",
            lines: d.snapshot ? JSON.parse(d.snapshot) : [],
          },
        );
      const file = await pdf(html, {
        s: { footer: title + " - " + e.reference },
      });
      await db.auditLog.create({
        data: {
          companyId: a.companyId,
          actorUserId: a.userId,
          action: "operations.download",
          entityType: "SalesFulfillment",
          entityId: e.id,
        },
      });
      res.attachment(e.action + "-" + e.id + ".pdf").send(file);
    } catch {
      res.status(503).json({ error: "Unable to render document." });
    }
  });
  router.get("/summary", async (req, res) => {
    const a = req.smartbizAuth!;
    const allowed = areaKey.options.filter(
      (area) =>
        a.enabledModules.includes(area) &&
        a.permissions.has(areas[area][0] + ":view") &&
        (area !== "sales" || a.permissions.has("Sales:view")),
    );
    if (!allowed.length)
      return res.status(403).json({ error: "No authorized sources." });
    try {
      const rows = await db.$queryRaw`WITH source AS NOT MATERIALIZED (
        SELECT * FROM operating_events WHERE company_id=${a.companyId}::uuid AND area IN (${Prisma.join(allowed)})
      ), linked AS (
        SELECT s.*,coalesce(pay.total,0) paid
        FROM source s LEFT JOIN (SELECT details->>'parent' AS invoice,sum((details->>'amount')::numeric) AS total FROM source WHERE action IN ('Collect','CreditNote') GROUP BY details->>'parent') pay ON pay.invoice=s.id::text
      )
      SELECT area,action,count(*)::int AS count,
        count(*) FILTER(WHERE CASE
          WHEN action='Plan' THEN NOT EXISTS(SELECT FROM source r WHERE r.details->>'parent'=s.id::text AND (r.action='Cancel' OR (r.action='Finish' AND coalesce((r.details->>'remaining')::numeric,0)=0)))
          WHEN action='Dispatch' THEN NOT EXISTS(SELECT FROM source r WHERE r.details->>'parent'=s.id::text AND r.action IN ('Return','Invoice'))
          WHEN action='Invoice' THEN (details->>'amount')::numeric>paid
          WHEN action='Quarantine' THEN NOT EXISTS(SELECT FROM source r WHERE r.details->>'parent'=s.id::text AND r.action='Disposition')
          WHEN action='Inspect' THEN details->>'result'='Fail' AND NOT EXISTS(SELECT FROM source r JOIN source v ON v.details->>'parent'=r.id::text AND v.action='Verify' WHERE r.details->>'parent'=s.id::text AND r.action='Correct')
          WHEN action IN ('Schedule','Breakdown') THEN NOT EXISTS(SELECT FROM source r WHERE r.details->>'parent'=s.id::text AND r.action='Service')
        END)::int AS open,
        sum((details->>'amount')::numeric)::text AS amount,
        CASE WHEN action='Invoice' THEN sum((details->>'amount')::numeric-paid)::text END AS outstanding
      FROM linked s GROUP BY area,action ORDER BY area,action`;
      const company = await db.company.findUniqueOrThrow({
        where: { id: a.companyId },
      });
      const indicators:Record<string,string>={};
      if(allowed.includes("finance")){
        const {balances}=await ledger(db,a.companyId);
        const net=balances.filter(b=>["Income","Expense"].includes(b.kind)).reduce((s,b)=>s.sub(b.balance),new D(0));
        indicators["Net income · open periods"]=net.toFixed(2)+" "+company.currencyCode;
      }
      if(allowed.includes("production")){
        const [yieldRow]=await db.$queryRaw<{rate:string|null}[]>`SELECT
          round(sum(good_quantity)*100/nullif(sum(good_quantity+rejected_quantity+wastage_quantity),0),2)::text rate
          FROM production_outputs p JOIN production_orders o ON p.production_order_id=o.id WHERE o.company_id=${a.companyId}::uuid`;
        if(yieldRow.rate) indicators["Production yield"]=yieldRow.rate+"%";
      }
      if(allowed.includes("maintenance")){
        const [down]=await db.$queryRaw<{minutes:string}[]>`SELECT coalesce(sum((details->>'downtime')::numeric),0)::text minutes
          FROM operating_events WHERE company_id=${a.companyId}::uuid AND area='maintenance' AND action='Service'`;
        indicators["Reported downtime"]=down.minutes+" min";
      }
      res.json({ rows, currency: company.currencyCode,indicators });
    } catch {
      res.status(503).json({ error: "Operations summary unavailable." });
    }
  });
  router.all("/:area", async (req, res) => {
    try {
      const a = req.smartbizAuth!,
        companyId = a.companyId;
      const area = areaKey.parse(req.params.area);
      const [grant, ...actions] = areas[area];
      const special=["payroll","workflow","branches"].includes(area);
      const moduleKey=area==="branches"?"inventory":special?"settings":area;
      check(
        (area !== "sales" || a.permissions.has("Sales:view")) &&
          (area !== "branches" || a.permissions.has("Inventory:view")) &&
          a.enabledModules.includes(moduleKey) &&
          a.permissions.has(grant + ":view"),
        "Access denied.",
        403,
      );
      check(await operationsReady(db), "Install migration 0011 first.", 503);
      const canPost = a.permissions.has(grant + ":create");
      if (req.method === "GET") {
        const events =
          await db.$queryRaw`SELECT e.id,e.action,e.reference,e.details,e.created_at AS date,u.full_name AS actor,(e.actor=${a.userId}::uuid) AS mine FROM operating_events e JOIN users u ON u.id=e.actor WHERE e.company_id=${companyId}::uuid AND area=${area} ORDER BY e.created_at DESC,e.id`;
        const items = ["production", "quality", "maintenance","sales"].includes(area)
          ? await db.item.findMany({
              where: { companyId, isActive: true },
              select: { id: true, name: true, itemCode: true },
              orderBy: { name: "asc" },
            })
          : [];
        const inventoryAccess =
          a.permissions.has("Inventory:view") &&
          a.permissions.has("Inventory:create") &&
          a.enabledModules.includes("inventory");
        const positions =
          ["production","sales","quality"].includes(area) && inventoryAccess
            ? await db.$queryRaw`SELECT p.item_id item,p.warehouse_id warehouse,p.lot_code lot,p.serial_code serial,p.expiry::text expiry,p.available::text available,i.name,i.item_code code,u.code unit,w.name location FROM inventory_positions p JOIN items i ON i.id=p.item_id JOIN units u ON u.id=i.unit_id JOIN warehouses w ON w.id=p.warehouse_id WHERE p.company_id=${companyId}::uuid AND i.is_active AND p.available>0 ORDER BY i.name,w.name,p.lot_code,p.serial_code`
            : [];
        const warehouses =
          ["production", "sales", "maintenance", "quality","branches"].includes(area) &&
          a.permissions.has("Inventory:view") &&
          a.enabledModules.includes("inventory")
            ? await db.warehouse.findMany({
                where: { companyId },
                select: { id: true, name: true },
              })
            : [];
        const orders =
          area === "sales"
            ? await db.$queryRaw`SELECT o.id,o.order_number AS "orderNumber",jsonb_build_object('name',c.name) customer,
          jsonb_agg(jsonb_build_object('id',l.id,'item',i.id,'name',i.name,'remaining',r.remaining::text,'unit',u.code) ORDER BY l.id) lines
          FROM sales_dispatch_remaining r JOIN sales_orders o ON o.id=r.order_id JOIN customers c ON c.id=o.customer_id
          JOIN sales_order_lines l ON l.id=r.line_id JOIN items i ON i.id=l.item_id JOIN units u ON u.id=i.unit_id
          WHERE r.company_id=${companyId}::uuid AND r.remaining>0 GROUP BY o.id,c.name ORDER BY o.order_number`
            : [];
        const requirements = area === "production" && a.permissions.has("Inventory:view") && a.enabledModules.includes("inventory")
          ? await db.$queryRaw`WITH demand AS (
            SELECT m.material_item_id item, o.planned_start::date due,
              sum(m.planned_quantity-m.issued_quantity) needed
            FROM production_materials m JOIN production_orders o ON o.id=m.production_order_id
            WHERE o.company_id=${companyId}::uuid AND o.status IN ('DRAFT','RELEASED','IN_PROGRESS')
              AND m.planned_quantity>m.issued_quantity GROUP BY 1,2
          ), supply AS (
            SELECT item_id, sum(available) available FROM inventory_positions
            WHERE company_id=${companyId}::uuid AND lot_code='' AND serial_code='' AND available>0 GROUP BY item_id
          ), net AS (
            SELECT d.*, greatest(0,coalesce(s.available,0)-coalesce(sum(needed) OVER
              (PARTITION BY item ORDER BY due ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0)) free
            FROM demand d LEFT JOIN supply s ON s.item_id=d.item
          ) SELECT i.item_code code,i.name,u.code unit,n.due::text due,n.needed::text needed,n.free::text free,
            greatest(n.needed-n.free,0)::text shortage FROM net n JOIN items i ON i.id=n.item
            JOIN units u ON u.id=i.unit_id ORDER BY n.due,i.item_code` : null;
        const receivables =
          area === "sales"
            ? await db.$queryRaw`SELECT i.reference,i.details->>'customer' customer,i.details->>'taxAmount' tax,
         i.details->>'amount' amount, ((i.details->>'amount')::numeric-coalesce(sum((p.details->>'amount')::numeric),0))::text balance
         FROM operating_events i LEFT JOIN operating_events p ON p.company_id=i.company_id AND p.area='sales' AND p.action IN ('Collect','CreditNote') AND p.details->>'parent'=i.id::text
         WHERE i.company_id=${companyId}::uuid AND i.area='sales' AND i.action='Invoice' GROUP BY i.id ORDER BY i.created_at DESC`
            : [];
        const book=area==="finance"?await ledger(db,companyId):null;
        const balances=book?.balances.sort((a,b)=>a.account.localeCompare(b.account))??[];
        const directory={where:{companyId,isActive:true},select:{id:true,name:true}};
        const suppliers=area==="production"&&inventoryAccess?await db.supplier.findMany(directory):[];
        const customers=area==="sales"?await db.customer.findMany(directory):[];
        const staff=area==="payroll"?await db.$queryRaw`SELECT id,code,name FROM employees WHERE company_id=${companyId}::uuid AND active ORDER BY name`:[];
        const people=["workflow","branches"].includes(area)?await db.user.findMany({
          where:area==="workflow"?eligibleReviewers(companyId):{companyId,isActive:true},select:{id:true,fullName:true},orderBy:{fullName:"asc"}}):[];
        const consolidated=area==="branches"?await db.$queryRaw`SELECT i.item_code code,i.name,u.code unit,
          sum(p.on_hand)::text total,jsonb_object_agg(p.location,p.qty) locations FROM
          (SELECT b.reference location,b.company_id,s.item_id,sum(s.on_hand) qty,sum(s.on_hand) on_hand
           FROM operating_events b JOIN inventory_positions s ON s.company_id=b.company_id AND s.warehouse_id::text=b.details->>'warehouse'
           WHERE b.area='branches' AND b.action='Branch' AND b.company_id=${companyId}::uuid GROUP BY b.reference,b.company_id,s.item_id) p
           JOIN items i ON i.company_id=p.company_id AND i.id=p.item_id JOIN units u ON u.id=i.unit_id
           GROUP BY i.item_code,i.name,u.code ORDER BY i.item_code`:[];
        const company = await db.company.findUniqueOrThrow({
          where: { id: companyId },
        });
        return res.json({
          events,
          items,
          warehouses,
          orders,
          canDownload: a.permissions.has("Documents:download"),
          canExport: a.permissions.has(grant + ":export"),
          positions,
          requirements,
          customers,suppliers,receipts:book?.receipts??[],through:book?.through,
          staff,people,consolidated,viewer:a.userId,today:await businessDate(db,companyId),admin:a.moduleAdmin,
          actions: canPost
            ? actions.filter(
                (action) =>
                  (!special||["Attendance","Leave","Request"].includes(action)||a.permissions.has(grant+":approve")) &&
                  (!["CreditNote","CreditLimit","CloseYear"].includes(action)||a.moduleAdmin) &&
                  (action!=="ConvertQuote"||a.permissions.has("Sales:create")) &&
                  (!["JobWork","VendorUse","VendorReturn"].includes(action)||inventoryAccess) &&
                  (!["Verify", "Disposition"].includes(action) ||
                    a.permissions.has("Quality:approve")) &&
                  (!["Quarantine", "Disposition"].includes(action) ||
                    inventoryAccess),
              )
            : [],
          balances,
          receivables,
          currency: company.currencyCode,
        });
      }
      check(req.method === "POST" && canPost, "Posting denied.", 403);
      const x = special?controls.parse(req.body):command.parse(req.body);
      check(actions.includes(x.action), "Invalid action.");
      await db.$transaction((tx) => post(tx, a, area, x), { timeout: 15000 });
      res.json({ id: x.request });
    } catch (e) {
      if (e instanceof Problem)
        return res.status(e.status).json({ error: e.message });
      if (e instanceof z.ZodError)
        return res.status(400).json({
          error:
            "Check " + e.issues[0].path.join(".") + " — " + e.issues[0].message,
        });
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.meta?.code === "23505"
      )
        return res.status(409).json({ error: "Reference already used." });
      console.error(e);
      res.status(500).json({ error: "Unable to process operation." });
    }
  });
  return router;
}
