import {Prisma,PrismaClient} from "@prisma/client";
import {RequestHandler} from "express";

import {inventoryReady} from "./stockLedger";
import {procurementReady} from "./procurement";

const sql=Prisma.sql;
type Group={label:string;value:number};
type Amount={label:string;currency:string;amount:string};
type Entry={title:string;subtitle:string;date:Date;status:string;id?:string;amount?:string;currency?:string};
type Summary={metrics:Group[];amounts?:Amount[];chart:string;bars:Group[];recent:string;rows:Entry[];attention?:Attention[];note?:string;trend?:Group[]};
type Db=Prisma.TransactionClient;
const metric=(label:string,value:number)=>({label,value});
const grants=new Map([["procurement","Purchase:view"],["inventory","Inventory:view"],["production","Production:view"],["sales","Sales:view"],["finance","Expenses:view"]]);

type Attention={label:string;count:number;screen?:string};
function flag(summary:Summary,label:string,count:number,screen?:string){
  if(count>0)(summary.attention??=[]).push({label,count,screen});
}

async function purchasing(db:Db,c:string,user:string,today:string,p:Set<string>,summary:Summary,finance:boolean,summaryZone:string){
  if(!p.has("Purchase:view")||!await procurementReady(db))return;
  if(!finance&&p.has("Purchase:approve")){
    const [reviews]=await db.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM purchase_requests
      WHERE company_id=${c}::uuid AND status='Submitted' AND actor<>${user}::uuid`;
    flag(summary,"Requisitions awaiting your review",reviews.n,"requisitions");
  }
  if(!p.has("SupplierInvoices:create")&&!p.has("SupplierPayments:create"))return;
  const balances=await db.$queryRaw<(Amount&{late:number})[]>`
    WITH bills AS (
      SELECT f.currency,f.due,f.amount-coalesce(sum(p.amount),0) AS balance
      FROM supplier_invoices f LEFT JOIN supplier_payments p ON p.company_id=f.company_id AND p.invoice_id=f.id
      WHERE f.company_id=${c}::uuid GROUP BY f.id,f.currency,f.due,f.amount
    )
    SELECT 'Supplier outstanding' AS label,currency,sum(balance)::text AS amount,
      count(*) FILTER(WHERE due<${today}::date AND balance>0)::int AS late
    FROM bills GROUP BY currency ORDER BY currency`;
  for(const {label,currency,amount} of balances)(summary.amounts??=[]).push({label,currency,amount});
  flag(summary,"Past-due supplier invoices",balances.reduce((n,r)=>n+r.late,0),"invoices");
  if(finance&&p.has("SupplierPayments:create")){
    const paid=await db.$queryRaw<Amount[]>`SELECT 'Supplier payments this month' AS label,f.currency,sum(p.amount)::text AS amount
      FROM supplier_payments p JOIN supplier_invoices f ON f.company_id=p.company_id AND f.id=p.invoice_id
      WHERE p.company_id=${c}::uuid AND (p.created_at AT TIME ZONE ${summaryZone})::date
        BETWEEN date_trunc('month',${today}::date) AND ${today}::date GROUP BY f.currency ORDER BY f.currency`;
    summary.amounts?.push(...paid);
  }
}

async function stockDetails(db:Db,c:string,today:string,currency:string,summary:Summary){
  if(!await inventoryReady(db)){
    summary.note="Valuation and batch expiry require inventory database update 0006.";
    return;
  }
  const [stock]=await db.$queryRaw<{value:string|null;missing:number;raw:number;finished:number;expired:number;soon:number}[]>`
    SELECT sum(round(i.standard_cost*p.on_hand,2)) FILTER(WHERE i.standard_cost>0)::text AS value,
      count(*) FILTER(WHERE coalesce(i.standard_cost,0)<=0)::int AS missing,
      count(DISTINCT i.id) FILTER(WHERE i.item_type='RAW_MATERIAL' AND p.on_hand>0)::int AS raw,
      count(DISTINCT i.id) FILTER(WHERE i.item_type='FINISHED_GOOD' AND p.on_hand>0)::int AS finished,
      count(DISTINCT (i.id,p.lot_code)) FILTER(WHERE p.on_hand>0 AND p.expiry<${today}::date)::int AS expired,
      count(DISTINCT (i.id,p.lot_code)) FILTER(WHERE p.on_hand>0 AND p.expiry BETWEEN ${today}::date AND ${today}::date+30)::int AS soon
    FROM inventory_positions p JOIN items i ON i.company_id=p.company_id AND i.id=p.item_id
    WHERE p.company_id=${c}::uuid AND p.on_hand<>0`;
  summary.metrics.push(metric("Raw materials in stock",stock.raw),metric("Finished goods in stock",stock.finished));
  if(stock.value!==null)summary.amounts=[{label:stock.missing?"Stock value (partial)":"Stock value",amount:stock.value,currency}];
  flag(summary,"Positions without a standard cost",stock.missing,"valuation");
  flag(summary,"Expired batches on hand",stock.expired,"lots");
  flag(summary,"Batches expiring within 30 days",stock.soon,"lots");
}

async function orders(db:Db,c:string,today:string,currency:string,po:boolean):Promise<Summary>{
  const source=po?sql`
    SELECT o.id,o.po_number AS title,s.name AS subtitle,o.order_date AS date,o.status,o.created_at,
      o.currency_code AS currency,o.expected_date,
      (SELECT sum(line_total) FROM purchase_order_lines WHERE purchase_order_id=o.id) AS total
    FROM purchase_orders o JOIN suppliers s ON s.id=o.supplier_id AND s.company_id=o.company_id
    WHERE o.company_id=${c}::uuid`:sql`
    SELECT o.id,o.order_number AS title,s.name AS subtitle,o.order_date AS date,o.status,o.created_at,
      ${currency}::text AS currency,NULL::date AS expected_date,
      (SELECT sum(line_total) FROM sales_order_lines WHERE sales_order_id=o.id) AS total
    FROM sales_orders o JOIN customers s ON s.id=o.customer_id AND s.company_id=o.company_id
    WHERE o.company_id=${c}::uuid`;
  const bars=await db.$queryRaw<Group[]>`WITH orders AS (${source})
    SELECT status AS label,count(*)::int AS value FROM orders GROUP BY status ORDER BY value DESC,status`;
  const amounts=await db.$queryRaw<Amount[]>`WITH orders AS (${source})
    SELECT 'Month to date' AS label,currency,sum(total)::text AS amount FROM orders
    WHERE status NOT IN ('DRAFT','CANCELLED') AND date BETWEEN date_trunc('month',${today}::date) AND ${today}::date
    GROUP BY currency ORDER BY currency`;
  const rows=await db.$queryRaw<Entry[]>`WITH orders AS (${source})
    SELECT id,title,subtitle,date,status,currency,total::text AS amount FROM orders ORDER BY created_at DESC,id LIMIT 8`;
  const count=(key:string)=>bars.find(b=>b.label===key)?.value||0;
  const metrics=[metric("Total orders",bars.reduce((n,b)=>n+b.value,0)),metric("Drafts",count("DRAFT")),
    metric(po?"Awaiting receipt":"Ordered",count("ORDERED")+count("PART_RECEIVED"))];
  const trend=await db.$queryRaw<Group[]>`WITH orders AS (${source}), months AS (
      SELECT generate_series(date_trunc('month',${today}::date)-interval '5 months',date_trunc('month',${today}::date),interval '1 month') AS start
    ) SELECT to_char(m.start,'Mon YY') label,count(o.id)::int value FROM months m
      LEFT JOIN orders o ON o.date>=m.start AND o.date<m.start+interval '1 month' AND o.date<=${today}::date
        AND o.status NOT IN ('DRAFT','CANCELLED')
      GROUP BY m.start ORDER BY m.start`;
  const summary:Summary={metrics,amounts,trend,chart:"Orders by status",bars,recent:"Recently created orders",rows};
  flag(summary,"Draft orders",count("DRAFT"),po?"po":"so");
  if(po){
    const [late]=await db.$queryRaw<{n:number}[]>`WITH orders AS (${source})
      SELECT count(*)::int AS n FROM orders WHERE status IN ('ORDERED','PART_RECEIVED') AND expected_date<${today}::date`;
    flag(summary,"Past expected date",late.n,"po");
    metrics.push(metric("Partially received",count("PART_RECEIVED")));
  }
  else{
    const confirmed=await db.$queryRaw<Amount[]>`WITH orders AS (${source})
      SELECT 'Confirmed order value' AS label,currency,sum(total)::text AS amount FROM orders
      WHERE status='ORDERED' GROUP BY currency`;
    amounts.push(...confirmed);
  }
  return summary;
}

async function inventory(db:Db,c:string):Promise<Summary>{
  const bars=await db.$queryRaw<Group[]>`
    WITH stock AS (SELECT item_id,sum(quantity) AS qty FROM stock_balances WHERE company_id=${c}::uuid GROUP BY item_id)
    SELECT CASE WHEN coalesce(qty,0)<=0 THEN 'Out of stock' WHEN i.minimum_stock>0 AND qty<=i.minimum_stock THEN 'Low stock'
      ELSE 'In stock' END AS label,count(*)::int AS value
    FROM items i LEFT JOIN stock ON stock.item_id=i.id WHERE i.company_id=${c}::uuid AND i.is_active
    GROUP BY 1 ORDER BY 1`;
  const rows=await db.$queryRaw<Entry[]>`
    SELECT i.item_code||' '||i.name AS title,t.transaction_type AS subtitle,t.transaction_date AS date,
      t.quantity_delta::text||' '||u.code AS status FROM inventory_transactions t
    JOIN items i ON i.id=t.item_id AND i.company_id=t.company_id JOIN units u ON u.id=i.unit_id AND u.company_id=i.company_id
    WHERE t.company_id=${c}::uuid ORDER BY t.transaction_date DESC,t.id LIMIT 8`;
  const count=(label:string)=>bars.find(b=>b.label===label)?.value||0;
  return {metrics:[metric("Active items",bars.reduce((n,b)=>n+b.value,0)),metric("Low stock",count("Low stock")),
    metric("Out of stock",count("Out of stock"))],chart:"Stock availability by item",bars,recent:"Latest stock movements",rows};
}

async function production(db:Db,c:string,today:string):Promise<Summary>{
  const bars=await db.$queryRaw<Group[]>`SELECT status AS label,count(*)::int AS value FROM production_orders
    WHERE company_id=${c}::uuid GROUP BY status ORDER BY value DESC,status`;
  const [late]=await db.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n FROM production_orders
    WHERE company_id=${c}::uuid AND status IN ('RELEASED','IN_PROGRESS') AND planned_end<${today}::date`;
  const rows=await db.$queryRaw<Entry[]>`
    SELECT o.order_number AS title,i.name||' / '||o.planned_quantity::text||' '||u.code AS subtitle,
      o.created_at AS date,o.status FROM production_orders o JOIN items i ON i.id=o.product_item_id AND i.company_id=o.company_id
      JOIN units u ON u.id=i.unit_id AND u.company_id=i.company_id WHERE o.company_id=${c}::uuid ORDER BY o.created_at DESC,o.id LIMIT 8`;
  const count=(label:string)=>bars.find(b=>b.label===label)?.value||0;
  const [work]=await db.$queryRaw<{pending:number;loss:number}[]>`
    SELECT count(*) FILTER(WHERE o.status IN ('RELEASED','IN_PROGRESS') AND EXISTS
      (SELECT 1 FROM production_materials m WHERE m.production_order_id=o.id AND m.issued_quantity<m.planned_quantity))::int pending,
      count(*) FILTER(WHERE o.status<>'CANCELLED' AND EXISTS
      (SELECT 1 FROM production_outputs r WHERE r.production_order_id=o.id AND (r.rejected_quantity>0 OR r.wastage_quantity>0)))::int loss
    FROM production_orders o WHERE o.company_id=${c}::uuid`;
  const summary:Summary={metrics:[metric("Draft plans",count("DRAFT")),metric("Released",count("RELEASED")),metric("In progress",count("IN_PROGRESS")),
    metric("Completed",count("COMPLETED")),metric("Past planned end",late.n)],chart:"Production orders by status",bars,recent:"Latest production orders",rows};
  flag(summary,"Orders past planned end",late.n);
  flag(summary,"Orders awaiting material issues",work.pending);
  flag(summary,"Orders with rejects or wastage",work.loss);
  return summary;
}

async function expenses(db:Db,c:string,today:string,currency:string,user:string,p:Set<string>):Promise<Summary>{
  const projectAccess=["Projects:view","Projects:finance","ProjectCosts:view"].every(k=>p.has(k));
  const source=sql`SELECT e.id,e.category,e.description,e.expense_date,e.created_at,
    COALESCE(pc.currency,${currency}) AS currency,
    CASE WHEN pc.id IS NULL THEN e.amount ELSE (SELECT sum(t.actual) FROM project_cost_transactions t
      WHERE t.company_id=e.company_id AND t.project_id=pc.project_id AND t.source_id=e.id) END AS amount
    FROM expenses e LEFT JOIN project_cost_transactions pc ON pc.company_id=e.company_id AND pc.source_id=e.id AND pc.kind='Expense'
    WHERE e.company_id=${c}::uuid AND (pc.id IS NULL OR (${projectAccess} AND (${p.has("Projects:all")} OR EXISTS
      (SELECT 1 FROM project_members m WHERE m.company_id=e.company_id AND m.project_id=pc.project_id AND m.user_id=${user}::uuid))))`;
  const amounts=await db.$queryRaw<Amount[]>`WITH entries AS (${source})
    SELECT 'Net expenses this month' AS label,currency,sum(amount)::text AS amount FROM entries
    WHERE expense_date BETWEEN date_trunc('month',${today}::date) AND ${today}::date GROUP BY currency ORDER BY currency`;
  const bars=await db.$queryRaw<Group[]>`WITH entries AS (${source})
    SELECT category AS label,count(*)::int AS value FROM entries WHERE amount>0 GROUP BY category ORDER BY value DESC,category LIMIT 6`;
  const [totals]=await db.$queryRaw<{posted:number;reversed:number}[]>`WITH entries AS (${source})
    SELECT count(*) FILTER(WHERE amount>0)::int AS posted,count(*) FILTER(WHERE amount=0)::int AS reversed FROM entries`;
  const rows=await db.$queryRaw<Entry[]>`WITH entries AS (${source})
    SELECT category AS title,description AS subtitle,expense_date AS date,currency,amount::text AS amount,
      CASE WHEN amount=0 THEN 'Reversed' ELSE 'Recorded' END AS status FROM entries ORDER BY created_at DESC,id LIMIT 8`;
  return {metrics:[metric("Recorded expenses",totals.posted),metric("Reversed",totals.reversed)],amounts,
    chart:"Top categories by active expense count",bars,recent:"Latest expenses",rows};
}

export function overview(db:PrismaClient):RequestHandler{
  return async(req,res)=>{
    const {companyId:c,userId,permissions,enabledModules}=req.smartbizAuth!;
    const key=String(req.params.module);
    if(!enabledModules.includes(key)||!permissions.has(grants.get(key)||""))return res.status(403).json({error:"Dashboard unavailable."});
    try{
      const result=await db.$transaction(async tx=>{
        const company=await tx.company.findUniqueOrThrow({where:{id:c},select:{currencyCode:true,settings:{select:{timezone:true}}}});
        const zone=company.settings?.timezone||"Asia/Kolkata";
        const today=new Intl.DateTimeFormat("sv-SE",{timeZone:zone}).format(new Date());
        const summary=key==="inventory"?await inventory(tx,c):key==="production"?await production(tx,c,today):
          key==="finance"?await expenses(tx,c,today,company.currencyCode,userId,permissions):
          await orders(tx,c,today,company.currencyCode,key==="procurement");
        if(key==="inventory"){
          await stockDetails(tx,c,today,company.currencyCode,summary);
          for(const m of summary.metrics)if(["Low stock","Out of stock"].includes(m.label))flag(summary,m.label,m.value,"stock-overview");
        }
        if((key==="procurement"||key==="finance")&&enabledModules.includes("procurement"))
          await purchasing(tx,c,userId,today,permissions,summary,key==="finance",zone);
        return {...summary,today,zone};
      },{isolationLevel:"RepeatableRead"});
      res.set("Cache-Control","private, no-store").json(result);
    }catch(error){
      console.error("Dashboard unavailable",key,error instanceof Prisma.PrismaClientKnownRequestError?error.code:"query");
      res.status(503).json({error:"Could not load the dashboard. Check company settings and retry."});
    }
  };
}
