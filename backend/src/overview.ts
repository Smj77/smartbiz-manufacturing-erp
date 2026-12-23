import {Prisma,PrismaClient} from "@prisma/client";
import {RequestHandler} from "express";

const sql=Prisma.sql;
type Group={label:string;value:number};
type Amount={label:string;currency:string;amount:string};
type Entry={title:string;subtitle:string;date:Date;status:string;id?:string;amount?:string;currency?:string};
type Summary={metrics:Group[];amounts?:Amount[];chart:string;bars:Group[];recent:string;rows:Entry[];alert?:string};
type Db=Prisma.TransactionClient;
const metric=(label:string,value:number)=>({label,value});
const grants=new Map([["procurement","Purchase:view"],["inventory","Inventory:view"],["production","Production:view"],["sales","Sales:view"],["finance","Expenses:view"]]);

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
  if(po){
    const [late]=await db.$queryRaw<{n:number}[]>`WITH orders AS (${source})
      SELECT count(*)::int AS n FROM orders WHERE status IN ('ORDERED','PART_RECEIVED') AND expected_date<${today}::date`;
    metrics.push(metric("Past expected date",late.n));
  }
  return {metrics,amounts,chart:"Orders by status",bars,recent:"Recently created orders",rows};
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
  return {metrics:[metric("Released",count("RELEASED")),metric("In progress",count("IN_PROGRESS")),
    metric("Completed",count("COMPLETED")),metric("Past planned end",late.n)],chart:"Production orders by status",bars,recent:"Latest production orders",rows};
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
        return {...summary,today,zone};
      },{isolationLevel:"RepeatableRead"});
      res.set("Cache-Control","private, no-store").json(result);
    }catch(error){
      console.error("Dashboard unavailable",key,error instanceof Prisma.PrismaClientKnownRequestError?error.code:"query");
      res.status(503).json({error:"Could not load the dashboard. Check company settings and retry."});
    }
  };
}
