import {Router,Request,Response,RequestHandler} from "express";
import {Prisma, PrismaClient} from "@prisma/client";
import {inventoryReady} from "./stockLedger";
import {procurementReady} from "./procurement";
import {z} from "zod";

type Definition={key:string;name:string;description:string;dependencies:string[];kind:"core"|"optional"|"planned";grant?:string};
const catalog:Definition[]=[
  {key:"dashboard",name:"Dashboard",description:"Authorized business activity",kind:"core",dependencies:[]},
  {key:"masters",name:"Master Data",description:"Items, suppliers and customers",kind:"core",dependencies:[]},
  {key:"procurement",name:"Procurement",description:"Purchase orders, allocations and order documents",kind:"optional",dependencies:["masters"],grant:"Purchase"},
  {key:"inventory",name:"Inventory",description:"Stock operations, tracking, reservations and reporting. Shared ledger controls stay active.",grant:"Inventory",kind:"optional",dependencies:["masters"]},
  {key:"production",name:"Production",description:"Production order dashboard and delay alerts",grant:"Production",kind:"optional",dependencies:["masters","inventory"]},
  {key:"sales",name:"Sales",description:"Sales orders and order documents",kind:"optional",dependencies:["masters"],grant:"Sales"},
  {key:"projects",name:"Project Management",description:"Proposals, planning, budgets, costing and reports",kind:"optional",dependencies:["masters"],grant:"Projects"},
  {key:"quality",name:"Quality Management",description:"Inspection and quality controls",kind:"optional",grant:"Quality",dependencies:["masters"]},
  {key:"maintenance",name:"Maintenance",description:"Equipment service and work orders",kind:"optional",grant:"Maintenance",dependencies:["masters"]},
  {key:"finance",name:"Finance and Expenses",description:"Operational expense dashboard. Project costs retain their existing controls.",grant:"Expenses",kind:"optional",dependencies:["masters"]},
  {key:"reports",name:"Reports and Analytics",description:"Reports inherit their source permissions",kind:"core",dependencies:[]},
  {key:"settings",name:"Settings and Administration",description:"Company administration and access controls",kind:"core",dependencies:[]}
];
const category="modules";
const stored=z.object({enabled:z.boolean(),version:z.number().int().nonnegative()});
const navigation=z.object({compact:z.boolean(),multi:z.boolean()}).strict();
const change=stored.extend({reason:z.string().trim().max(250).optional()}).strict();
const licenses=z.record(z.array(z.string()));
function entitlementList(company:string){
  const raw=process.env.SMARTBIZ_MODULE_ENTITLEMENTS;
  if(raw===undefined)return undefined;
  try{
    const map=licenses.parse(JSON.parse(raw));
    return map[company]??map["*"]??[];
  }catch{return []}
}
export async function modules(db:Prisma.TransactionClient,companyId:string){
  const rows=await db.applicationSetting.findMany({where:{companyId,category}});
  const list=entitlementList(companyId);
  const states=catalog.map(d=>{
    const row=rows.find(r=>r.key===d.key);
    const value=row?stored.parse(row.value):{enabled:true,version:0};
    const allowed=d.kind==="core"||(d.kind==="optional"&&(!list||list.includes(d.key)));
    const configured=d.kind==="core"||(d.kind==="optional"&&value.enabled);
    return {...d,entitled:allowed,configured,enabled:allowed&&configured,version:value.version};
  });
  // Propagate dependency failures regardless of declaration order.
  for(let pass=0;pass<states.length;pass++){
    let changed=false;
    for(const state of states){
      if(state.enabled&&state.dependencies.some(key=>!states.find(d=>d.key===key)?.enabled)){
        state.enabled=false;
        changed=true;
      }
    }
    if(!changed)break;
  }
  return states.map(state=>({
    ...state,
    blockedBy:state.dependencies.filter(key=>!states.find(d=>d.key===key)?.enabled),
    requiredBy:states.filter(d=>d.enabled&&d.dependencies.includes(state.key)).map(d=>d.key)
  }));
}
export function applyPolicy(grants:Set<string>,states:Awaited<ReturnType<typeof modules>>){
  const enabled=states.filter(s=>s.enabled).map(s=>s.key);
  for(const p of grants){
    const prefix=p.split(":")[0];
    if((["Purchase","PurchaseReceipts","PurchaseReturns","SupplierInvoices","SupplierPayments"].includes(prefix)&&!enabled.includes("procurement"))||
       (prefix==="Quality"&&!enabled.includes("quality"))||(prefix==="Maintenance"&&!enabled.includes("maintenance"))||
       (prefix==="Production"&&!enabled.includes("production"))||
       (prefix==="Sales"&&!enabled.includes("sales"))||
       (prefix.startsWith("Project")&&!enabled.includes("projects")))grants.delete(p);
  }
  return enabled;
}
export async function preferences(db:PrismaClient,companyId:string,key:string){
  const row=await db.applicationSetting.findUnique({where:{companyId_category_key:{companyId,category:"navigation",key}}});
  return row?navigation.parse(row.value):{compact:false,multi:true};
}

export function moduleRoutes(db:PrismaClient){
  const router=Router();
  const handle=(fn:(req:Request,res:Response)=>Promise<unknown>):RequestHandler=>(req,res,next)=>{
    res.set("Cache-Control","private, no-store");
    fn(req,res).catch(next);
  };
  router.put("/navigation",handle(async(req,res)=>{
    const {companyId,userId:key}=req.smartbizAuth!;
    const input=navigation.safeParse(req.body);
    if(!input.success)return res.status(400).json({error:"Invalid navigation preferences."});
    const scope={companyId,category:"navigation",key};
    await db.applicationSetting.upsert({where:{companyId_category_key:scope},create:{...scope,value:input.data},update:{value:input.data,updatedAt:new Date()}});
    res.json(input.data);
  }));
  router.use((req,res,next)=>{
    const auth=req.smartbizAuth!;
    if(!auth.moduleAdmin||!auth.permissions.has("Settings:view")||
      (req.method==="PUT"&&!auth.permissions.has("Settings:edit")))return res.status(403).json({error:"Company administrator permission required."});
    next();
  });
  router.get("/",handle(async(req,res)=>{
    const {companyId,archiveGrants:permissions}=req.smartbizAuth!;
    const items=await modules(db,companyId);
    const history=await db.auditLog.findMany({where:{companyId,entityType:"CompanyModule"},orderBy:{createdAt:"desc"},take:50,
      select:{id:true,entityId:true,action:true,createdAt:true,details:true,actor:{select:{fullName:true,companyId:true}}}});
    const [inventory,procurement]=await Promise.all([inventoryReady(db),procurementReady(db)]);
    res.json({
      items:items.map(s=>({...s,
        archive:!s.configured&&s.entitled&&!!s.grant&&permissions.has(s.grant+":view"),
        notice:!s.entitled?undefined:s.key==="inventory"&&!inventory?
          "Stock operations require database update 0006. The dashboard is available separately.":
          s.key==="procurement"&&!procurement?"Sourcing and receipts require database update 0005.":undefined
      })),
      history:history.map(({actor,details,...event})=>{
        const metadata=z.object({version:z.number(),reason:z.string().optional()}).safeParse(details);
        return {...event,...(metadata.success?metadata.data:{}),actor:actor?.companyId===companyId?{fullName:actor.fullName}:null};
      })
    });
  }));
  router.get("/:key/history",handle(async(req,res)=>{
    const {companyId,userId,archiveGrants:permissions}=req.smartbizAuth!;
    const item=(await modules(db,companyId)).find(s=>s.key===req.params.key);
    if(!item?.grant||!item.entitled||item.configured||!permissions.has(item.grant+":view"))
      return res.status(403).json({error:"Historical access unavailable."});
    // Archive identifiers only. Exclude project-linked expenses from company-wide history.
    if(["quality","maintenance"].includes(item.key))return res.json(await db.$queryRaw`SELECT reference AS code,action AS status,created_at AS "createdAt" FROM operating_events WHERE company_id=${companyId}::uuid AND area=${item.key} ORDER BY created_at DESC LIMIT 100`);
    if(item.key==="production")return res.json(await db.$queryRaw`SELECT order_number AS code,status,created_at AS "createdAt"
      FROM production_orders WHERE company_id=${companyId}::uuid ORDER BY created_at DESC,id DESC LIMIT 100`);
    if(item.key==="inventory")return res.json(await db.$queryRaw`SELECT id AS code,transaction_type AS status,created_at AS "createdAt"
      FROM inventory_transactions WHERE company_id=${companyId}::uuid ORDER BY created_at DESC,id DESC LIMIT 100`);
    if(item.key==="finance")return res.json(await db.$queryRaw`SELECT e.id AS code,'Expense' AS status,e.created_at AS "createdAt"
      FROM expenses e WHERE e.company_id=${companyId}::uuid AND NOT EXISTS
      (SELECT 1 FROM project_cost_transactions p WHERE p.company_id=e.company_id AND p.source_id=e.id)
      ORDER BY e.created_at DESC,e.id DESC LIMIT 100`);
    if(!["projects","sales","procurement"].includes(item.key))return res.sendStatus(403);
    const where={companyId}, orderBy={createdAt:"desc" as const};
    const rows=item.key==="projects"
      ?await db.project.findMany({where:{companyId,...(permissions.has("Projects:all")?{}:{members:{some:{companyId,userId}}})},orderBy,take:100,select:{code:true,status:true,createdAt:true}})
      :item.key==="sales"?await db.salesOrder.findMany({where,orderBy,take:100,select:{orderNumber:true,status:true,createdAt:true}})
      :await db.purchaseOrder.findMany({where,orderBy,take:100,select:{poNumber:true,status:true,createdAt:true}});
    res.json(rows);
  }));
  router.put("/:key",handle(async(req,res)=>{
    const {companyId,userId}=req.smartbizAuth!;
    const parsed=change.safeParse(req.body);
    if(!parsed.success)return res.status(400).json({error:"Expected a module state and version."});
    const {enabled,version}=parsed.data;
    const key=String(req.params.key);
    const result=await db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM companies WHERE id=${companyId}::uuid FOR UPDATE`;
      const states=await modules(tx,companyId);
      const item=states.find(s=>s.key===key);
      if(!item?.entitled||item.kind!=="optional")return "This module cannot be changed.";
      if(item.version!==version)return "Configuration changed. Refresh before retrying.";
      if(enabled&&item.blockedBy.length)return "Enable required modules first.";
      if(!enabled&&item.requiredBy.length)return "Disable dependent modules first.";
      if(!enabled&&["quality","inventory"].includes(key)){
        const [installed]=await tx.$queryRaw<{ok:boolean}[]>`SELECT to_regclass('public.quality_holds') IS NOT NULL ok`;
        if(installed.ok&&(await tx.$queryRaw<unknown[]>`SELECT 1 FROM quality_holds WHERE company_id=${companyId}::uuid LIMIT 1`).length)return "Resolve open quarantine holds first.";
      }
      if(item.configured===enabled)return;
      const value={enabled,version:version+1},scope={companyId,category,key};
      await tx.applicationSetting.upsert({where:{companyId_category_key:scope},create:{...scope,value},update:{value,updatedAt:new Date()}});
      await tx.auditLog.create({data:{companyId,actorUserId:userId,entityType:"CompanyModule",entityId:key,
        action:enabled?"module.enabled":"module.disabled",details:{...value,previous:item.configured,reason:parsed.data.reason||""}}});
    });
    if(result)return res.status(409).json({error:result});
    res.json({saved:true});
  }));
  router.use((_error:unknown,_req:import("express").Request,res:import("express").Response,_next:import("express").NextFunction)=>{
    res.status(503).json({error:"Unable to process module configuration."});
  });
  return router;
}
