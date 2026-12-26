import {Prisma,PrismaClient} from "@prisma/client";
import {Router} from "express";
import {randomUUID} from "node:crypto";
import Excel from "exceljs";
import {z} from "zod";
import {stock,inventoryReady,lockPosition,position,plain,tracking,businessDate,type Trace} from "./stockLedger";
import {sha256} from "./security";
import {Problem,check} from "./projects/business";
import type {Auth} from "./projects/ledger";
import {transferAccess} from "./businessControls";

type Tx=Prisma.TransactionClient;
const D=Prisma.Decimal;
const id=z.string().uuid().toLowerCase();
const decimal=z.string().regex(/^\d{1,12}(\.\d{1,3})?$/);
const qty=decimal.refine(x=>new D(x).gt(0),"Positive quantity required");
const price=z.string().regex(/^\d{1,12}(\.\d{1,4})?$/);
const base={item:id,warehouse:id,tracking:tracking.default(plain)};
const parent={parent:id};
const command=z.discriminatedUnion("action",[
  z.object({action:z.literal("receipt"),...base,quantity:qty,cost:price}),
  z.object({action:z.literal("issue"),...base,quantity:qty,parent:id.optional()}),
  z.object({action:z.literal("transfer"),...base,quantity:qty,destination:id}),
  z.object({action:z.literal("reserve"),...base,quantity:qty}),
  z.object({action:z.literal("release"),...parent,quantity:qty}),
  z.object({action:z.literal("count"),...base,quantity:decimal,expected:decimal}),
  z.object({action:z.literal("adjust"),...base,quantity:qty,direction:z.enum(["increase","decrease"]),expected:decimal}),
  z.object({action:z.literal("approve"),...parent}),
  z.object({action:z.literal("reject"),...parent}),
  z.object({action:z.literal("cost"),item:id,cost:price,previous:price})
]);
const envelope=z.object({key:id,reason:z.string().trim().min(1).max(300)});
type Command=z.infer<typeof command>;
type Operation=Trace & {id:string;item:string;warehouse:string;action:string;actor:string;quantity:Prisma.Decimal;
  previous:Prisma.Decimal;remaining:Prisma.Decimal;decision:string|null;reason:string;date:Date;name:string;location:string};
const operationFields=Prisma.sql`
  SELECT o.id,o.action,o.item_id item,o.warehouse_id warehouse,o.lot_code lot,o.serial_code serial,o.expiry::text expiry,
    o.quantity,o.previous,o.reason,o.actor,o.parent_id parent,o.created_at date,o.unit_cost cost,o.previous_cost AS "previousCost",
    i.item_code code,i.name,u.code unit,w.name location,d.name destination,
    o.held+coalesce((SELECT sum(h.held) FROM inventory_operations h WHERE h.parent_id=o.id AND h.company_id=o.company_id),0) remaining,
    (SELECT r.action FROM inventory_operations r WHERE r.parent_id=o.id AND r.company_id=o.company_id AND r.action IN ('approve','reject')) decision
  FROM inventory_operations o JOIN items i ON i.id=o.item_id AND i.company_id=o.company_id
  JOIN units u ON u.id=i.unit_id AND u.company_id=i.company_id
  LEFT JOIN warehouses w ON w.id=o.warehouse_id AND w.company_id=o.company_id
  LEFT JOIN warehouses d ON d.id=o.destination AND d.company_id=o.company_id`;

async function execute(tx:Tx,a:Auth,v:Command,key:string,reason:string,payload:string){
  const c=a.companyId,user=a.userId,action=v.action;
  const permission=action==="cost"?"edit":action==="approve"||action==="reject"?"approve":"create";
  check(a.permissions.has("Inventory:"+permission),"Inventory permission required.",403);
  // Match the locking order of GRNs and returns, then lock the balance shared with projects.
  await tx.$queryRaw`SELECT id FROM companies WHERE id=${c}::uuid FOR UPDATE`;
  const [prior]=await tx.$queryRaw<{id:string;payload:string;actor:string}[]>`SELECT id,payload,actor FROM inventory_operations WHERE company_id=${c}::uuid AND request_key=${key}::uuid`;
  if(prior){
    check(prior.actor===user&&prior.payload===payload,"Request already used.",409);
    return prior.id;
  }
  const parentId="parent" in v?v.parent:null;
  const original=parentId?(await tx.$queryRaw<Operation[]>`${operationFields} WHERE o.company_id=${c}::uuid AND o.id=${parentId}::uuid`)[0]:undefined;
  if(parentId)check(original,"Source not found.",404);
  const item="item" in v?v.item:original!.item;
  const warehouse="warehouse" in v?v.warehouse:original?.warehouse??null;
  const t="tracking" in v?v.tracking:original||plain;
  const record=await tx.item.findFirst({where:{id:item,companyId:c,isActive:true},include:{unit:true}});
  check(record&&record.unit.companyId===c,"Select an active company item.");
  const op=randomUUID(),destination=v.action==="transfer"?v.destination:null;
  const cost="cost" in v?new D(v.cost):record.standardCost;
  let quantity=new D("quantity" in v?v.quantity:0),held=new D(0),previous:Prisma.Decimal|null=null;
  const deltas:{wh:string;qty:Prisma.Decimal;kind:string}[]=[];
  if(v.action==="cost"){
    check(cost.gt(0),"Enter a positive standard cost.");
    check(record.standardCost.eq(v.previous),"Cost changed. Refresh before updating.",409);
    await tx.item.update({where:{companyId:c,id:item},data:{standardCost:cost}});
  }else{
    check(warehouse&&await tx.warehouse.findFirst({where:{companyId:c,id:warehouse}}),"Invalid warehouse.");
    if(v.action==="transfer"){
      const [migration]=await tx.$queryRaw<{ok:boolean}[]>`SELECT to_regclass('public.branch_location') IS NOT NULL ok`;
      if(migration.ok)await transferAccess(tx,a,warehouse,v.destination);
    }
    check(!t.expiry||t.lot,"An expiry date requires a lot.");
    await lockPosition(tx,c,item,warehouse);
    const current=await position(tx,c,item,warehouse,t);
    previous=current.qty;
    if(current.qty.gt(0))check(current.expiry===t.expiry,"Lot expiry changed. Refresh and retry.",409);
    if("quantity" in v){
      check(quantity.decimalPlaces()<=record.unit.decimalPlaces,"Quantity exceeds unit precision.");
      if(t.serial)check(quantity.eq(1)||(v.action==="count"&&quantity.isZero()),"Serial quantity must be one.");
    }
    if(v.action==="approve"||v.action==="reject"){
      check(original&&["adjust","count"].includes(original.action)&&!original.decision,"Review unavailable.",409);
      check(original.actor!==user,"A different reviewer is required.",403);
      quantity=original.quantity;
      if(v.action==="approve"){
        check(current.qty.eq(original.previous),"Stock changed since submission. Reject and recount.",409);
        const delta=original.action==="count"?quantity.minus(current.qty):quantity;
        if(!delta.isZero())deltas.push({wh:warehouse,qty:delta,kind:"STOCK_ADJUSTMENT"});
      }
    }else if(v.action==="count"||v.action==="adjust"){
      check(current.qty.eq(v.expected),"Stock changed. Refresh before submitting.",409);
      if(v.action==="adjust"&&v.direction==="decrease")quantity=quantity.neg();
      const delta=v.action==="count"?quantity.minus(current.qty):quantity;
      check(current.free.add(delta).gte(0),"Release reservations before reducing stock.",409);
      check(!t.serial||current.qty.add(delta).lte(1),"A serial cannot have multiple units.");
    }else if(v.action==="release"||v.action==="issue"){
      if(original){
        check(original.action==="reserve"&&original.item===item&&original.warehouse===warehouse&&original.lot===t.lot&&original.serial===t.serial,"Reservation does not match.");
        check(original.actor===user||a.permissions.has("Inventory:edit"),"Only the owner or inventory editor can use this reservation.",403);
        check(original.remaining.gte(quantity),"Reservation balance exceeded.",409);
        held=quantity.neg();
      }
      if(v.action==="issue")deltas.push({wh:warehouse,qty:quantity.neg(),kind:"MATERIAL_ISSUE"});
    }else if(v.action==="reserve"){
      check(current.free.gte(quantity),"Insufficient unreserved stock.",409);
      if(t.expiry)check(t.expiry>=await businessDate(tx,c),"Expired stock cannot be reserved.");
      held=quantity;
    }else if(v.action==="transfer"){
      check(destination!==warehouse&&await tx.warehouse.findFirst({where:{companyId:c,id:v.destination}}),"Choose a different company warehouse.");
      deltas.push({wh:warehouse,qty:quantity.neg(),kind:"TRANSFER_OUT"},{wh:v.destination,qty:quantity,kind:"TRANSFER_IN"});
    }else if(v.action==="receipt"){
      deltas.push({wh:warehouse,qty:quantity,kind:"MATERIAL_RECEIPT"});
    }
  }
  await tx.$executeRaw`INSERT INTO inventory_operations(id,company_id,request_key,payload,action,item_id,warehouse_id,destination,lot_code,
    serial_code,expiry,quantity,previous,held,unit_cost,previous_cost,reason,actor,parent_id)
    VALUES(${op}::uuid,${c}::uuid,${key}::uuid,${payload},${action},${item}::uuid,${warehouse}::uuid,${destination}::uuid,
    ${t.lot},${t.serial},${t.expiry}::date,${quantity},${previous},${held},${cost},${record.standardCost},${reason},${user}::uuid,${parentId}::uuid)`;
  for(const line of deltas)await stock(tx,a,op,item,line.wh,line.qty,cost,line.kind,randomUUID(),true,"INVENTORY",t);
  await tx.auditLog.create({data:{companyId:c,actorUserId:user,action:"inventory."+action,entityType:"InventoryOperation",entityId:op,
    details:{item,warehouse,parentId:parentId||null}}});
  return op;
}

type Position=Trace & {item:string;warehouse:string;code:string;name:string;location:string;unit:string;
  onHand:Prisma.Decimal;held:Prisma.Decimal;project:Prisma.Decimal;available:Prisma.Decimal;cost:Prisma.Decimal;value:Prisma.Decimal|null};
type Entry=Trace & {id:string;item:string;warehouse:string;code:string;name:string;location:string;unit:string;
  date:Date;type:string;source:string;quantity:Prisma.Decimal;cost:Prisma.Decimal;reference:string;reason:string|null};
async function snapshot(tx:Tx,a:Auth){
  const companyId=a.companyId;
  const company=await tx.company.findUniqueOrThrow({where:{id:companyId},select:{currencyCode:true}});
  const today=await businessDate(tx,companyId);
  const items=await tx.item.findMany({where:{companyId,isActive:true,unit:{companyId}},orderBy:{itemCode:"asc"},
    select:{id:true,itemCode:true,name:true,standardCost:true,minimumStock:true,unit:{select:{code:true,decimalPlaces:true}}}});
  const warehouses=await tx.warehouse.findMany({where:{companyId},orderBy:[{isDefault:"desc"},{name:"asc"}],select:{id:true,name:true}});
  const positions=await tx.$queryRaw<Position[]>`
    SELECT p.item_id item,p.warehouse_id warehouse,p.lot_code lot,p.serial_code serial,p.expiry::text expiry,
      i.item_code code,i.name,w.name location,u.code unit,p.on_hand "onHand",p.held,p.project_held project,p.available,
      i.standard_cost cost,CASE WHEN i.standard_cost>0 THEN round(i.standard_cost*p.on_hand,2) END AS value
    FROM inventory_positions p JOIN items i ON i.company_id=p.company_id AND i.id=p.item_id
    JOIN units u ON u.company_id=p.company_id AND u.id=i.unit_id JOIN warehouses w ON w.company_id=p.company_id AND w.id=p.warehouse_id
    WHERE p.company_id=${companyId}::uuid AND (p.on_hand<>0 OR p.held<>0 OR p.project_held<>0)
    ORDER BY i.item_code,w.name,p.lot_code,p.serial_code`;
  const ledger=await tx.$queryRaw<Entry[]>`
    SELECT t.id,t.transaction_date date,t.item_id item,t.warehouse_id warehouse,t.transaction_type type,
      t.quantity_delta quantity,t.unit_cost cost,t.reference_type source,t.reference_id reference,
      t.lot_code lot,t.serial_code serial,t.expiry::text expiry,i.item_code code,i.name,u.code unit,w.name location,o.reason,
      g.receipt_number grn
    FROM inventory_transactions t JOIN items i ON i.company_id=t.company_id AND i.id=t.item_id
    JOIN units u ON u.company_id=t.company_id AND u.id=i.unit_id JOIN warehouses w ON w.company_id=t.company_id AND w.id=t.warehouse_id
    LEFT JOIN inventory_operations o ON t.reference_type='INVENTORY' AND t.reference_id=o.id AND o.company_id=t.company_id
    LEFT JOIN goods_receipts g ON t.reference_type='GRN' AND t.reference_id=g.id AND g.company_id=t.company_id
    WHERE t.company_id=${companyId}::uuid ORDER BY t.transaction_date DESC,t.id DESC`;
  const history=await tx.$queryRaw<Operation[]>`${operationFields} WHERE o.company_id=${companyId}::uuid ORDER BY o.created_at DESC`;
  const free=new Map<string,Prisma.Decimal>();
  let valuation=new D(0),missing=0;
  for(const p of positions){
    if(!p.expiry||p.expiry>=today)free.set(p.item,(free.get(p.item)||new D(0)).add(p.available));
    if(p.value)valuation=valuation.add(p.value);
    else if(!p.onHand.isZero())missing++;
  }
  const reorder=items.flatMap(i=>{
    const available=free.get(i.id)||new D(0);
    if(i.minimumStock.lte(0)||available.gt(i.minimumStock))return [];
    return [{item:i.id,code:i.itemCode,name:i.name,unit:i.unit.code,minimum:i.minimumStock,available,shortfall:i.minimumStock.minus(available)}];
  });
  const [drift]=await tx.$queryRaw<{count:number}[]>`WITH ledger AS (
    SELECT item_id,warehouse_id,sum(quantity_delta) qty FROM inventory_transactions WHERE company_id=${companyId}::uuid GROUP BY 1,2
    ), balances AS (SELECT * FROM stock_balances WHERE company_id=${companyId}::uuid)
    SELECT count(*)::int count FROM ledger FULL JOIN balances USING(item_id,warehouse_id) WHERE coalesce(qty,0)<>coalesce(quantity,0)`;
  return {items,warehouses,positions,history,ledger,reorder,valuation,missing,drift:drift.count,currency:company.currencyCode,today,me:a.userId};
}
async function workbook(data:Awaited<ReturnType<typeof snapshot>>){
  const book=new Excel.Workbook();
  function add(title:string,keys:string[],rows:object[]){
    const ws=book.addWorksheet(title,{views:[{state:"frozen",ySplit:1}]});
    ws.columns=keys.map(key=>({header:key.replace(/([A-Z])/g," $1").toUpperCase(),key,width:20}));
    for(const row of rows)ws.addRow(keys.map(k=>{
      const v=(row as Record<string,unknown>)[k];
      return D.isDecimal(v)?v.toNumber():v??"";
    }));
    ws.getRow(1).eachCell(cell=>{
      cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF002D56"}};
      cell.font={bold:true,color:{argb:"FFFFFFFF"}};
    });
    ws.autoFilter={from:{row:1,column:1},to:{row:1,column:keys.length}};
  }
  const base=["code","name","unit","location","lot","serial","expiry"];
  add("Stock "+data.currency,[...base,"onHand","held","project","available","cost","value"],data.positions);
  add("Ledger",["date",...base,"type","quantity","cost","source","grn","reference","reason"],data.ledger);
  add("Reorder",["code","name","unit","minimum","available","shortfall"],data.reorder);
  add("Operations",["date","action",...base,"destination","previous","quantity","cost","previousCost","decision","reason","id","parent"],data.history);
  return book.xlsx.writeBuffer();
}
export function inventory(db:PrismaClient){
  const router=Router();
  router.use(async(req,res,next)=>{
    res.set("Cache-Control","private, no-store");
    if(!req.smartbizAuth?.permissions.has("Inventory:view"))return res.status(403).json({error:"Inventory view permission required."});
    try{
      if(!await inventoryReady(db))return res.status(503).json({error:"Inventory migration required."});
      next();
    }catch{res.status(503).json({error:"Inventory unavailable."})}
  });
  router.get(["/","/export"],async(req,res)=>{
    const auth=req.smartbizAuth!,download=req.path.toLowerCase().startsWith("/export");
    if(download&&!auth.permissions.has("Inventory:export"))return res.status(403).json({error:"Export permission required."});
    try{
      const data=await db.$transaction(tx=>snapshot(tx,auth),{isolationLevel:"RepeatableRead",timeout:20000});
      if(!download)return res.json(data);
      const bytes=await workbook(data);
      await db.auditLog.create({data:{companyId:auth.companyId,actorUserId:auth.userId,action:"inventory.export",entityType:"Inventory"}});
      res.attachment("Inventory-"+data.today+".xlsx").send(Buffer.from(bytes));
    }catch{res.status(503).json({error:"Unable to load inventory records."})}
  });
  router.post("/",async(req,res)=>{
    try{
      const v=command.parse(req.body),{key,reason}=envelope.parse(req.body);
      const payload=sha256(JSON.stringify({v,reason}));
      const result=await db.$transaction(tx=>execute(tx,req.smartbizAuth!,v,key,reason,payload),{timeout:20000});
      res.json({id:result});
    }catch(e){
      if(e instanceof Problem)return res.status(e.status).json({error:e.message});
      if(e instanceof z.ZodError)return res.status(400).json({error:"Check "+e.issues[0].path.join(".")+" and try again."});
      if(e instanceof Prisma.PrismaClientKnownRequestError&&(e.code==="P2002"||e.meta?.code==="23505"))
        return res.status(409).json({error:"Serial number or operation already recorded."});
      res.status(503).json({error:"Unable to post. Refresh before retrying."});
    }
  });
  return router;
}
