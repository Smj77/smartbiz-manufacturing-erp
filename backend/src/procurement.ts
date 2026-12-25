import {stock,tracking,receiptTrace} from "./stockLedger";
import Excel from "exceljs";
import {Prisma,PrismaClient} from "@prisma/client";
import {Router} from "express";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {check,Problem} from "./projects/business";
import {Auth,quantity} from "./projects/ledger";
import {createReceipt,syncOrder} from "./projects/stock";
import {allocateNumber} from "./documents/config";
import {amounts} from "./documents/data";
import {sha256} from "./security";

type Tx=Prisma.TransactionClient;
type Order=(tx:Tx,a:Auth,input:unknown)=>Promise<{id:string;number:string}>;
const D=Prisma.Decimal;
const uuid=z.string().uuid(),date=z.string().date(),remark=z.string().trim().min(1).max(500);
const ref=z.string().trim().min(1).max(60).toUpperCase();
const cash=z.string().regex(/^\d{1,14}(\.\d{1,2})?$/).refine(v=>new D(v).gt(0));
const command=z.discriminatedUnion("action",[
  z.object({action:z.literal("request"),item:uuid,quantity,date,reason:remark}),
  z.object({action:z.literal("review"),id:uuid,decision:z.enum(["Approved","Rejected"]),reason:remark}),
  z.object({action:z.literal("rfq"),id:uuid,suppliers:z.array(uuid).min(1).max(50)}),
  z.object({action:z.literal("quote"),id:uuid,reference:ref,rate:z.string().regex(/^\d{1,10}(\.\d{1,4})?$/).refine(v=>new D(v).gt(0)),tax:z.string().regex(/^\d{1,3}(\.\d{1,3})?$/).refine(v=>+v<=100),date}),
  z.object({action:z.literal("award"),id:uuid,version:z.string().length(64).optional(),reason:z.string().trim().max(500).optional()}),
  z.object({action:z.literal("receive"),id:uuid,warehouse:uuid,quantity,tracking:tracking.optional()}),
  z.object({action:z.literal("return"),id:uuid,quantity,reason:remark}),
  z.object({action:z.literal("invoice"),id:uuid,reference:ref,amount:cash,date}),
  z.object({action:z.literal("pay"),id:uuid,reference:ref,amount:cash,expectedBalance:cash.optional()})
]);
const rights={request:["create"],review:["approve"],rfq:["create"],quote:["create"],award:["approve","create"],
  receive:["PurchaseReceipts:create","Inventory:view","Inventory:create"],return:["PurchaseReturns:create","Inventory:view","Inventory:create"],invoice:["SupplierInvoices:create"],pay:["SupplierPayments:create"]};
function allow(a:Auth,action:keyof typeof rights){
  return rights[action].every(k=>a.permissions.has(k.includes(":")?k:"Purchase:"+k));
}
export async function procurementReady(tx:Tx){
  const [row]=await tx.$queryRaw<{ok:boolean}[]>`SELECT to_regclass('public.procurement_actions') IS NOT NULL AS ok`;
  return row.ok;
}
type Req={id:string;number:string;item:string;name:string;quantity:Prisma.Decimal;actor:string;status:string;required:string;rfq:string};
type Quote={id:string;request:string;supplier:string;rate:Prisma.Decimal|null;tax:Prisma.Decimal;delivery:string;reference:string};
type Line={id:string;po:string;number:string;item:string;currency:string;supplier:string;rate:Prisma.Decimal;discount:Prisma.Decimal;tax:Prisma.Decimal;available:Prisma.Decimal;warehouse:string|null};
type Receipt=Line&{receipt:string;line:string;net:Prisma.Decimal;invoiced:boolean;warehouse:string;cost:Prisma.Decimal};
type Invoice={due:string;amount:Prisma.Decimal;id:string;balance:Prisma.Decimal;reference:string;currency:string};
function compareOffers(r:Req,offers:Quote[],currency:string){
  const priced=offers.map(q=>({...q,total:q.rate?amounts(r.quantity,q.rate,q.tax).total:null}));
  const totals=priced.flatMap(q=>q.total?[q.total]:[]);
  const best=totals.length?D.min(...totals):null;
  const version=sha256(JSON.stringify([currency,r.id,r.quantity,r.required,
    priced.map(q=>[q.id,q.total,q.delivery]).sort(([a],[b])=>String(a).localeCompare(String(b)))]));
  return priced.map(q=>({...q,version,pending:offers.length-totals.length,
    premium:q.total&&best?q.total.minus(best):null,late:!!q.delivery&&q.delivery>r.required}));
}

function summarizeInvoices(rows:Invoice[],today:string){
  const totals=new Map<string,{currency:string;outstanding:Prisma.Decimal;overdue:Prisma.Decimal;dueToday:Prisma.Decimal}>();
  const invoices=rows.map(f=>{
    const days=Math.round((Date.parse(today)-Date.parse(f.due))/86400000);
    const bucket=f.balance.isZero()?"Paid":days<0?"Upcoming":days===0?"Due today":
      days<=30?"1-30 days overdue":days<=60?"31-60 days overdue":"61+ days overdue";
    const group=totals.get(f.currency)??{currency:f.currency,outstanding:new D(0),overdue:new D(0),dueToday:new D(0)};
    group.outstanding=group.outstanding.plus(f.balance);
    if(days>0)group.overdue=group.overdue.plus(f.balance);
    if(days===0)group.dueToday=group.dueToday.plus(f.balance);
    totals.set(f.currency,group);
    return {...f,bucket,paid:f.amount.minus(f.balance)};
  });
  return {invoices,balances:[...totals.values()]};
}
function requests(tx:Tx,c:string){
  return tx.$queryRaw<Req[]>`SELECT r.id,r.number,r.item_id item,i.name,u.code unit,r.quantity,r.actor,r.status,r.required_on::text required,
    author.full_name AS requester,reviewer.full_name AS reviewer,
    (SELECT a.details->>'reason' FROM audit_logs a WHERE a.company_id=r.company_id AND a.entity_type='Procurement'
      AND a.entity_id=r.order_id::text AND a.action='procurement.award' ORDER BY a.created_at DESC LIMIT 1) AS "awardReason",
    r.rfq,r.purpose,r.decision,r.order_id AS "orderId",o.po_number AS "orderNumber" FROM purchase_requests r
    JOIN items i ON i.company_id=r.company_id AND i.id=r.item_id JOIN units u ON u.id=i.unit_id AND u.company_id=r.company_id
    LEFT JOIN users author ON author.company_id=r.company_id AND author.id=r.actor
    LEFT JOIN users reviewer ON reviewer.company_id=r.company_id AND reviewer.id=r.reviewer
    LEFT JOIN purchase_orders o ON o.company_id=r.company_id AND o.id=r.order_id
    WHERE r.company_id=${c}::uuid ORDER BY r.created_at DESC`;
}
function quotes(tx:Tx,c:string){
  return tx.$queryRaw<Quote[]>`SELECT q.id,q.request_id request,q.supplier_id supplier,s.name,q.rate,q.tax,q.delivery::text delivery,q.reference,q.selected
    FROM supplier_quotes q JOIN suppliers s ON s.id=q.supplier_id AND s.company_id=q.company_id WHERE q.company_id=${c}::uuid ORDER BY s.name`;
}
const orderFields=Prisma.sql`l.id,o.id po,o.po_number number,l.item_id item,o.supplier_id supplier,s.name vendor,i.name,u.code unit,
  o.currency_code currency,l.rate,l.tax_percent tax,l.discount_percent discount,l.quantity,o.status`;
const orderFrom=Prisma.sql`FROM purchase_order_lines l JOIN purchase_orders o ON o.id=l.purchase_order_id
  JOIN suppliers s ON s.company_id=o.company_id AND s.id=o.supplier_id
  JOIN items i ON i.id=l.item_id AND i.company_id=o.company_id JOIN units u ON u.id=i.unit_id AND u.company_id=o.company_id`;
function lines(tx:Tx,c:string){
  return tx.$queryRaw<Line[]>`SELECT ${orderFields},o.warehouse_id warehouse,coalesce(l.expected_date,o.expected_date)::text expected,
    l.quantity-coalesce((SELECT sum(quantity) FROM project_cost_transactions pc WHERE pc.company_id=o.company_id
      AND pc.purchase_line_id=l.id AND pc.kind='Order'),0)
    -coalesce((SELECT sum(t.quantity_delta) FROM goods_receipt_lines gl JOIN goods_receipts g ON g.id=gl.goods_receipt_id
      JOIN inventory_transactions t ON t.reference_id=g.id AND t.company_id=g.company_id AND t.reference_type='GRN'
      WHERE g.company_id=o.company_id AND gl.purchase_order_line_id=l.id),0) available
    ${orderFrom} WHERE o.company_id=${c}::uuid AND o.status IN ('ORDERED','PART_RECEIVED')
    AND NOT EXISTS(SELECT 1 FROM goods_receipts g JOIN goods_receipt_lines gl ON gl.goods_receipt_id=g.id
      WHERE g.purchase_order_id=o.id AND g.status='POSTED'
      AND NOT EXISTS(SELECT 1 FROM inventory_transactions t WHERE t.reference_type='GRN' AND t.reference_id=g.id AND t.company_id=o.company_id)
      AND NOT EXISTS(SELECT 1 FROM project_cost_transactions pc WHERE pc.company_id=o.company_id AND pc.source_line=gl.id AND pc.kind='Receive'))
    ORDER BY o.created_at DESC`;
}
function receipts(tx:Tx,c:string){
  return tx.$queryRaw<Receipt[]>`SELECT ${orderFields},g.id receipt,g.receipt_number grn,g.receipt_date::text date,gl.id line,gl.warehouse_id warehouse,
    gl.received_quantity received, t.unit_cost cost, w.name location,
    gl.received_quantity-coalesce((SELECT sum(quantity) FROM purchase_returns x WHERE x.receipt_line=gl.id AND x.company_id=o.company_id),0) net,
    EXISTS(SELECT 1 FROM supplier_invoices x WHERE x.receipt_line=gl.id AND x.company_id=o.company_id) invoiced
    ${orderFrom} JOIN goods_receipt_lines gl ON gl.purchase_order_line_id=l.id AND gl.item_id=l.item_id
    JOIN goods_receipts g ON g.id=gl.goods_receipt_id AND g.company_id=o.company_id AND g.purchase_order_id=o.id
    JOIN warehouses w ON w.company_id=o.company_id AND w.id=gl.warehouse_id
    JOIN inventory_transactions t ON t.id=g.id AND t.company_id=o.company_id AND t.reference_type='GRN'
    WHERE o.company_id=${c}::uuid AND g.status='POSTED' ORDER BY g.created_at DESC`;
}
function invoices(tx:Tx,c:string){
  return tx.$queryRaw<Invoice[]>`SELECT f.id,f.reference,f.amount,f.currency,f.due::text due,g.receipt_number grn,s.name,o.po_number AS "orderNumber",
    f.amount-coalesce((SELECT sum(p.amount) FROM supplier_payments p WHERE p.company_id=f.company_id AND p.invoice_id=f.id),0) balance
    FROM supplier_invoices f JOIN suppliers s ON s.company_id=f.company_id AND s.id=f.supplier_id
    JOIN goods_receipt_lines l ON l.id=f.receipt_line JOIN goods_receipts g ON g.id=l.goods_receipt_id AND g.company_id=f.company_id
    JOIN purchase_orders o ON o.company_id=f.company_id AND o.id=g.purchase_order_id
    WHERE f.company_id=${c}::uuid ORDER BY f.due,f.id`;
}
function match(r:Receipt){return amounts(r.net,r.rate,r.tax,r.discount).total}
async function read(tx:Tx,a:Auth){
  const c=a.companyId,where={companyId:c,isActive:true};
  const company=await tx.company.findUniqueOrThrow({where:{id:c},select:{currencyCode:true,settings:{select:{timezone:true}}}});
  const today=new Intl.DateTimeFormat("sv-SE",{timeZone:company.settings?.timezone||"Asia/Kolkata"}).format(new Date());
  const reqs=await requests(tx,c),offers=await quotes(tx,c);
  const grouped=new Map<string,Quote[]>();
  for(const q of offers){
    const group=grouped.get(q.request)??[];
    group.push(q);
    grouped.set(q.request,group);
  }
  const financial=allow(a,"invoice")||allow(a,"pay");
  const rs=await receipts(tx,c);
  return {today,exportable:a.permissions.has("Purchase:export"),currency:company.currencyCode,me:a.userId,actions:(Object.keys(rights) as (keyof typeof rights)[]).filter(k=>allow(a,k)),
    requests:reqs,quotes:reqs.flatMap(r=>compareOffers(r,grouped.get(r.id)??[],company.currencyCode)),
    items:await tx.item.findMany({where,select:{id:true,name:true,itemCode:true,unit:{select:{code:true}}},orderBy:{name:"asc"}}),
    suppliers:await tx.supplier.findMany({where,select:{id:true,name:true},orderBy:{name:"asc"}}),
    warehouses:await tx.warehouse.findMany({where:{companyId:c},select:{id:true,name:true},orderBy:{isDefault:"desc"}}),
    lines:(await lines(tx,c)).filter(l=>l.available.gt(0)),
    receipts:rs.map(r=>({...r,amount:match(r)})),
    returns:await tx.$queryRaw`SELECT x.number,x.quantity,x.reason,g.receipt_number grn,x.created_at::date::text date FROM purchase_returns x
      JOIN goods_receipt_lines l ON l.id=x.receipt_line JOIN goods_receipts g ON g.id=l.goods_receipt_id AND g.company_id=x.company_id
      WHERE x.company_id=${c}::uuid ORDER BY x.created_at DESC`,
    ...summarizeInvoices(financial?await invoices(tx,c):[],today),
    payments:allow(a,"pay")?await tx.$queryRaw`SELECT p.reference,p.amount,f.reference invoice,f.currency,s.name,
      (p.created_at AT TIME ZONE ${company.settings?.timezone||"Asia/Kolkata"})::date::text date FROM supplier_payments p
      JOIN supplier_invoices f ON p.invoice_id=f.id AND p.company_id=f.company_id JOIN suppliers s ON s.company_id=f.company_id AND s.id=f.supplier_id WHERE p.company_id=${c}::uuid ORDER BY p.created_at DESC`:[]
  };
}

async function execute(tx:Tx,a:Auth,v:z.infer<typeof command>,createPO:Order){
  const c=a.companyId,u=a.userId,id=randomUUID();
  const company=await tx.company.findUniqueOrThrow({where:{id:c},select:{currencyCode:true,settings:{select:{timezone:true}}}});
  const today=new Intl.DateTimeFormat("sv-SE",{timeZone:company.settings?.timezone||"Asia/Kolkata"}).format(new Date());
  const number=(prefix:string)=>allocateNumber(tx,c,prefix,today,{prefix,padding:6});
  if(v.action==="request"){
    check(await tx.item.findFirst({where:{id:v.item,companyId:c,isActive:true}}),"Choose an active item.");
    const n=await number("PR");
    await tx.$executeRaw`INSERT INTO purchase_requests(id,company_id,number,item_id,quantity,required_on,purpose,actor,status)
      VALUES(${id}::uuid,${c}::uuid,${n},${v.item}::uuid,${new D(v.quantity)},${v.date}::date,${v.reason},${u}::uuid,'Submitted')`;
    return {id,number:n};
  }
  if(v.action==="review"||v.action==="rfq"){
    const r=(await requests(tx,c)).find(x=>x.id===v.id);
    check(r,"Requisition unavailable.",404);
    if(v.action==="review"){
      check(r.actor!==u,"A different reviewer is required.",403);
      check(r.status==="Submitted","Already reviewed.",409);
      await tx.$executeRaw`UPDATE purchase_requests SET status=${v.decision},reviewer=${u}::uuid,decision=${v.reason}
        WHERE company_id=${c}::uuid AND id=${r.id}::uuid`;
      return {id:r.id,number:r.number};
    }
    check(r.status==="Approved","Only approved requisitions can be sourced.",409);
    check(await tx.supplier.count({where:{id:{in:v.suppliers},companyId:c,isActive:true}})===v.suppliers.length,"Choose distinct active suppliers.");
    const n=await number("RFQ");
    await tx.$executeRaw`UPDATE purchase_requests SET status='Quoted',rfq=${n} WHERE company_id=${c}::uuid AND id=${r.id}::uuid`;
    for(const supplier of v.suppliers)await tx.$executeRaw`INSERT INTO supplier_quotes(company_id,request_id,supplier_id)
      VALUES(${c}::uuid,${r.id}::uuid,${supplier}::uuid)`;
    return {id:r.id,number:n};
  }
  if(v.action==="quote"||v.action==="award"){
    const offers=await quotes(tx,c);
    const q=offers.find(x=>x.id===v.id);
    check(q,"Invitation unavailable.",404);
    const r=(await requests(tx,c)).find(x=>x.id===q.request);
    check(r?.status==="Quoted","RFQ is closed.",409);
    if(v.action==="quote"){
      check(!q.rate,"Quotation already recorded.",409);
      await tx.$executeRaw`UPDATE supplier_quotes SET reference=${v.reference},rate=${new D(v.rate)},tax=${new D(v.tax)},delivery=${v.date}::date
        WHERE company_id=${c}::uuid AND id=${q.id}::uuid`;
      return {id:q.id,number:v.reference};
    }
    check(q.rate,"Enter the quotation first.");
    const comparison=compareOffers(r,offers.filter(x=>x.request===r.id),company.currencyCode).find(x=>x.id===q.id)!;
    check(!v.version||comparison.version===v.version,"Quotations changed. Refresh and compare the current offers before awarding.",409);
    check(await tx.item.findFirst({where:{id:r.item,companyId:c,isActive:true}})&&await tx.supplier.findFirst({where:{id:q.supplier,companyId:c,isActive:true}}),"Inactive item or supplier.");
    const order=await createPO(tx,a,{supplierId:q.supplier,orderDate:today,expectedDate:q.delivery,status:"DRAFT",currencyCode:company.currencyCode,
      vendorReference:q.reference,notes:r.number+" / "+r.rfq,lines:[{itemId:r.item,quantity:+r.quantity,rate:+q.rate,taxPercent:+q.tax}]});
    await tx.$executeRaw`UPDATE supplier_quotes SET selected=true WHERE company_id=${c}::uuid AND id=${q.id}::uuid`;
    await tx.$executeRaw`UPDATE purchase_requests SET status='Ordered',order_id=${order.id}::uuid WHERE company_id=${c}::uuid AND id=${r.id}::uuid`;
    return order;
  }
  if(v.action==="pay"){
    const f=(await invoices(tx,c)).find(x=>x.id===v.id);
    check(f,"Invoice unavailable.",404);
    check(!v.expectedBalance||f.balance.eq(v.expectedBalance),"The invoice balance changed. Refresh before recording payment.",409);
    check(f.balance.gte(v.amount),"Payment exceeds outstanding balance.",409);
    await tx.$executeRaw`INSERT INTO supplier_payments(id,company_id,invoice_id,reference,amount,actor)
      VALUES(${id}::uuid,${c}::uuid,${v.id}::uuid,${v.reference},${new D(v.amount)},${u}::uuid)`;
    return {id,number:v.reference};
  }
  const target=v.action==="receive"?Prisma.sql`l.id=${v.id}::uuid`:Prisma.sql`l.id IN (SELECT purchase_order_line_id FROM goods_receipt_lines WHERE id=${v.id}::uuid)`;
  await tx.$queryRaw`SELECT o.id FROM purchase_orders o JOIN purchase_order_lines l ON o.id=l.purchase_order_id
    WHERE o.company_id=${c}::uuid AND ${target} FOR UPDATE OF o`;
  if(v.action==="receive"){
    const l=(await lines(tx,c)).find(x=>x.id===v.id);
    check(l&&l.available.gte(v.quantity),"Order unavailable or quantity exceeds the unallocated balance.",409);
    check(l.currency===company.currencyCode,"Only company-currency warehouse receipts are supported.");
    check(await tx.warehouse.findFirst({where:{companyId:c,id:v.warehouse}})&&(!l.warehouse||v.warehouse===l.warehouse),"Check receiving warehouse.");
    const qty=new D(v.quantity),cost=l.rate.mul(new D(100).minus(l.discount)).div(100).toDecimalPlaces(4);
    if(v.tracking)check(a.enabledModules.includes("inventory"),"Inventory tracking is unavailable.",403);
    const grn=await createReceipt(tx,a,id,l.po,l.id,l.item,v.warehouse,qty);
    await stock(tx,a,id,l.item,v.warehouse,qty,cost,"PURCHASE_RECEIPT",id,false,"GRN",v.tracking);
    await syncOrder(tx,c,l.po);
    return {id:grn.lineId,number:grn.n};
  }
  const r=(await receipts(tx,c)).find(x=>x.line===v.id);
  check(r,"Receipt unavailable.",404);
  check(!r.invoiced&&r.net.gt(0),"Receipt already invoiced or fully returned.",409);
  if(v.action==="return"){
    check(r.net.gte(v.quantity),"Return exceeds receipt balance.",409);
    const n=await number("PRT"),qty=new D(v.quantity);
    await stock(tx,a,r.receipt,r.item,r.warehouse,qty.neg(),r.cost,"PURCHASE_RETURN",id,true,"GRN",await receiptTrace(tx,c,r.receipt));
    await tx.$executeRaw`INSERT INTO purchase_returns(id,company_id,number,receipt_line,quantity,reason,actor)
      VALUES(${id}::uuid,${c}::uuid,${n},${r.line}::uuid,${qty},${v.reason},${u}::uuid)`;
    await syncOrder(tx,c,r.po);
    return {id,number:n};
  }
  check(match(r).eq(v.amount),"Invoice must match the net receipt at PO rates including discount and tax.",409);
  await tx.$executeRaw`INSERT INTO supplier_invoices(id,company_id,supplier_id,receipt_line,reference,amount,currency,due,actor)
    VALUES(${id}::uuid,${c}::uuid,${r.supplier}::uuid,${r.line}::uuid,${v.reference},${new D(v.amount)},${r.currency},${v.date}::date,${u}::uuid)`;
  return {id,number:v.reference};
}

export function procurement(db:PrismaClient,createPO:Order){
  const router=Router();
  router.use(async(req,res,next)=>{
    res.set("Cache-Control","private, no-store");
    if(!req.smartbizAuth?.permissions.has("Purchase:view"))return res.status(403).json({error:"Purchase access required."});
    try{
      if(!await procurementReady(db))return res.status(503).json({error:"Procurement migration required."});
      next();
    }catch{res.status(503).json({error:"Procurement unavailable."})}
  });
  router.get("/",async(req,res)=>{
    try{res.json(await db.$transaction(tx=>read(tx,req.smartbizAuth!),{isolationLevel:"RepeatableRead",timeout:15000}))}
    catch{res.status(503).json({error:"Unable to load procurement records."})}
  });
  router.get("/export",async(req,res)=>{
    const auth=req.smartbizAuth!;
    if(!auth.permissions.has("Purchase:export"))return res.status(403).json({error:"Export access required."});
    try{
      const data=await db.$transaction(tx=>read(tx,auth),{isolationLevel:"RepeatableRead",timeout:15000});
      const book=new Excel.Workbook();
      function sheet(title:string,columns:string[],rows:object[]){
        const ws=book.addWorksheet(title,{views:[{state:"frozen",ySplit:1}]});
        ws.columns=columns.map(key=>({header:key.replace(/([A-Z])/g," $1").toUpperCase(),key,width:22}));
        const numeric=new Set(["premium","paid","amount","balance","tax","rate","total","quantity","available","net","received"]);
        for(const row of rows)ws.addRow(columns.map(key=>{
          const value=(row as Record<string,unknown>)[key];
          if(value==null)return "";
          return numeric.has(key)?Number(value):String(value);
        }));
        ws.getRow(1).eachCell(cell=>{
          cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF002D56"}};
          cell.font={bold:true,color:{argb:"FFFFFFFF"}};
        });
        ws.autoFilter={from:{row:1,column:1},to:{row:1,column:columns.length}};
      }
      sheet("Requests",["number","name","quantity","unit","purpose","required","status","requester","reviewer","decision","rfq","orderNumber","awardReason"],data.requests);
      sheet("Quotations",["rfq","name","reference","rate","tax","total","currency","premium","delivery","late","selected"],
        data.quotes.map(q=>({...q,rfq:data.requests.find(r=>r.id===q.request)?.rfq,currency:data.currency})));
      sheet("Open general lines",["number","vendor","name","unit","quantity","available","expected","rate","currency"],data.lines);
      sheet("Receipts",["number","grn","date","vendor","name","location","unit","received","net","amount","currency","invoiced"],data.receipts);
      sheet("Returns",["number","grn","date","quantity","reason"],data.returns as object[]);
      if(allow(auth,"invoice")||allow(auth,"pay"))sheet("Invoices",["reference","orderNumber","grn","name","amount","paid","balance","currency","due","bucket"],data.invoices);
      if(allow(auth,"pay"))sheet("Payments",["reference","invoice","name","date","amount","currency"],data.payments as object[]);
      const bytes=await book.xlsx.writeBuffer();
      await db.auditLog.create({data:{companyId:auth.companyId,actorUserId:auth.userId,action:"procurement.export",entityType:"Procurement"}});
      res.attachment("Procurement-"+data.today+".xlsx").send(Buffer.from(bytes));
    }catch{res.status(503).json({error:"Report unavailable."})}
  });
  router.post("/",async(req,res)=>{
    const a=req.smartbizAuth!,companyId=a.companyId,actorUserId=a.userId;
    try{
      const v=command.parse(req.body),key=uuid.parse(req.body.key);
      check(allow(a,v.action),"Permission denied.",403);
      const payload=sha256(JSON.stringify(v));
      const result=await db.$transaction(async tx=>{
        await tx.$queryRaw`SELECT id FROM companies WHERE id=${companyId}::uuid FOR UPDATE`;
        const [prior]=await tx.$queryRaw<{actor:string;payload:string;result:Prisma.JsonValue}[]>`
          SELECT actor,payload,result FROM procurement_actions WHERE company_id=${companyId}::uuid AND request_key=${key}::uuid`;
        if(prior){
          check(prior.actor===actorUserId&&prior.payload===payload,"Request key already used.",409);
          return prior.result;
        }
        const output=await execute(tx,a,v,createPO);
        await tx.$executeRaw`INSERT INTO procurement_actions(company_id,request_key,actor,payload,result)
          VALUES(${companyId}::uuid,${key}::uuid,${actorUserId}::uuid,${payload},${JSON.stringify(output)}::jsonb)`;
        await tx.auditLog.create({data:{companyId,actorUserId,action:"procurement."+v.action,entityType:"Procurement",entityId:output.id,details:{number:output.number,key,...(v.action==="award"?{quoteId:v.id,reason:v.reason||""}:{})}}});
        return output;
      },{timeout:20000});
      res.json(result);
    }catch(e){
      if(e instanceof Problem)return res.status(e.status).json({error:e.message});
      if(e instanceof z.ZodError)return res.status(400).json({error:"Check "+e.issues[0].path.join(".")+" and try again."});
      if(e instanceof Prisma.PrismaClientKnownRequestError&&(e.code==="P2002"||e.meta?.code==="23505"))
        return res.status(409).json({error:"Reference or transaction already recorded."});
      res.status(503).json({error:"Unable to post. Refresh and verify the transaction before retrying."});
    }
  });
  return router;
}
