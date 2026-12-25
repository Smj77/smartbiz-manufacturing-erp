import {Router,Request,Response,RequestHandler} from "express";
import {Prisma, PrismaClient} from "@prisma/client";
import {z} from "zod";

type Definition={key:string;name:string;description:string;dependencies:string[];kind:"core"|"optional"|"planned";grant?:string};
const catalog:Definition[]=[
  {key:"dashboard",name:"Dashboard",description:"Authorized business activity",kind:"core",dependencies:[]},
  {key:"masters",name:"Master Data",description:"Items, suppliers and customers",kind:"core",dependencies:[]},
  {key:"procurement",name:"Procurement",description:"Purchase orders, allocations and order documents",kind:"optional",dependencies:["masters"],grant:"Purchase"},
  {key:"inventory",name:"Inventory",description:"Stock operations, tracking, reservations and reporting. Shared ledger controls stay active.",kind:"optional",dependencies:["masters"]},
  {key:"production",name:"Production",description:"Production order dashboard and delay alerts",kind:"optional",dependencies:["masters","inventory"]},
  {key:"sales",name:"Sales",description:"Sales orders and order documents",kind:"optional",dependencies:["masters"],grant:"Sales"},
  {key:"projects",name:"Project Management",description:"Proposals, planning, budgets, costing and reports",kind:"optional",dependencies:["masters"],grant:"Projects"},
  {key:"quality",name:"Quality Management",description:"Inspection and quality controls",kind:"planned",dependencies:["masters"]},
  {key:"maintenance",name:"Maintenance",description:"Equipment service and work orders",kind:"planned",dependencies:["masters"]},
  {key:"finance",name:"Finance and Expenses",description:"Operational expense dashboard. Project costs retain their existing controls.",kind:"optional",dependencies:["masters"]},
  {key:"reports",name:"Reports and Analytics",description:"Reports inherit their source permissions",kind:"core",dependencies:[]},
  {key:"settings",name:"Settings and Administration",description:"Company administration and access controls",kind:"core",dependencies:[]}
];
const category="modules";
const stored=z.object({enabled:z.boolean(),version:z.number().int().nonnegative()});
const navigation=z.object({compact:z.boolean(),multi:z.boolean()}).strict();
const change=stored.strict();
const licenses=z.record(z.array(z.string()));
function entitled(company:string,key:string){
  const raw=process.env.SMARTBIZ_MODULE_ENTITLEMENTS;
  if(raw===undefined)return true;
  try{
    const map=licenses.parse(JSON.parse(raw));
    return (map[company]??map["*"]??[]).includes(key);
  }catch{return false}
}
export async function modules(db:Prisma.TransactionClient,companyId:string){
  const rows=await db.applicationSetting.findMany({where:{companyId,category}});
  const states=catalog.map(d=>{
    const row=rows.find(r=>r.key===d.key);
    const value=row?stored.parse(row.value):{enabled:true,version:0};
    const allowed=d.kind==="core"||(d.kind==="optional"&&entitled(companyId,d.key));
    return {...d,entitled:allowed,enabled:d.kind==="core"||(allowed&&value.enabled),version:value.version};
  });
  for(const s of states)if(s.dependencies.some(k=>!states.find(v=>v.key===k)?.enabled))s.enabled=false;
  return states;
}
export function applyPolicy(grants:Set<string>,states:Awaited<ReturnType<typeof modules>>){
  const enabled=states.filter(s=>s.enabled).map(s=>s.key);
  for(const p of grants){
    const prefix=p.split(":")[0];
    if((prefix==="Purchase"&&!enabled.includes("procurement"))||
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
      select:{entityId:true,action:true,createdAt:true,actor:{select:{fullName:true}}}});
    res.json({items:items.map(s=>({...s,archive:!s.enabled&&s.entitled&&!!s.grant&&permissions.has(s.grant+":view")})),history});
  }));
  router.get("/:key/history",handle(async(req,res)=>{
    const {companyId,userId,archiveGrants:permissions}=req.smartbizAuth!;
    const item=(await modules(db,companyId)).find(s=>s.key===req.params.key);
    if(!item?.grant||!item.entitled||item.enabled||!permissions.has(item.grant+":view"))
      return res.status(403).json({error:"Historical access unavailable."});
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
      if(enabled&&item.dependencies.some(k=>!states.find(s=>s.key===k)?.enabled))return "Enable required modules first.";
      if(!enabled&&states.some(s=>s.enabled&&s.dependencies.includes(key)))return "Disable dependent modules first.";
      if(item.enabled===enabled)return;
      const value={enabled,version:version+1},scope={companyId,category,key};
      await tx.applicationSetting.upsert({where:{companyId_category_key:scope},create:{...scope,value},update:{value,updatedAt:new Date()}});
      await tx.auditLog.create({data:{companyId,actorUserId:userId,entityType:"CompanyModule",entityId:key,
        action:enabled?"module.enabled":"module.disabled",details:value}});
    });
    if(result)return res.status(409).json({error:result});
    res.json({saved:true});
  }));
  router.use((_error:unknown,_req:import("express").Request,res:import("express").Response,_next:import("express").NextFunction)=>{
    res.status(503).json({error:"Unable to process module configuration."});
  });
  return router;
}
