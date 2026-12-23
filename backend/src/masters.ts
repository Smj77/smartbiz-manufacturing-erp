import {Prisma, PrismaClient} from "@prisma/client";
import {Router,RequestHandler} from "express";
import {z} from "zod";
import {configuration,defaults} from "./projects/business";
import {sha256} from "./security";

type Tx=Prisma.TransactionClient;
export async function workforceReady(tx:Tx){
  const [result]=await tx.$queryRaw<{ready:boolean}[]>`SELECT to_regclass('public.employees') IS NOT NULL
    AND to_regclass('public.resources') IS NOT NULL AS ready`;
  return result.ready;
}
const name=z.string().trim().min(1).max(100);
const code=z.string().trim().min(1).max(32).toUpperCase();
const person={code,name:name.max(120),active:z.boolean()};
const preset=z.object({code,name:name.max(80),active:z.boolean(),value:z.number().finite().min(0)});
const input=z.discriminatedUnion("kind",[
  z.object({kind:z.literal("categories"),name}).strict(),
  z.object({kind:z.literal("units"),name:name.max(50),code:code.max(12),decimalPlaces:z.number().int().min(0).max(6)}).strict(),
  z.object({kind:z.literal("warehouses"),name,location:z.string().trim().max(300),isDefault:z.boolean()}).strict(),
  z.object({kind:z.literal("departments"),name:name.max(80)}).strict(),
  z.object({kind:z.literal("employees"),...person,department:name.max(80),userId:z.string().uuid().nullable()}).strict(),
  z.object({kind:z.literal("resources"),...person,resourceType:z.enum(["Employee","Equipment","Work area","Other"]),employeeId:z.string().uuid().nullable()}).strict(),
  preset.extend({kind:z.literal("tax-codes"),value:z.number().min(0).max(100).multipleOf(.001)}).strict(),
  preset.extend({kind:z.literal("payment-terms"),value:z.number().int().min(0).max(3650)}).strict()
]);
const kinds=input.options.map(o=>o.shape.kind.value);
type Kind=typeof kinds[number];
class Conflict extends Error{}
function check(ok:unknown,message:string):asserts ok{if(!ok)throw new Conflict(message)}
const tag=(obj:object)=>sha256(JSON.stringify(obj));
async function departments(tx:Tx,companyId:string){
  const row=await tx.projectConfig.findFirst({where:{companyId},orderBy:{version:"desc"}});
  return {version:row?.version||0,data:row?configuration.parse(row.data):defaults};
}
export async function presets(tx:Tx,companyId:string,category:string){
  const records=await tx.applicationSetting.findMany({where:{companyId,category},orderBy:{key:"asc"}});
  return records.map(r=>({id:r.id,...preset.parse(r.value)}));
}
export async function setDefault(tx:Tx,companyId:string,id:string){
  const where={companyId};
  if(id)check(await tx.warehouse.findFirst({where:{companyId,id}}),"Invalid warehouse.");
  await tx.warehouse.updateMany({where:{...where,isDefault:true},data:{isDefault:false}});
  if(id)await tx.warehouse.update({where:{companyId,id},data:{isDefault:true}});
  const scope={companyId,category:"inventory",key:"defaultWarehouseId"};
  await tx.applicationSetting.upsert({where:{companyId_category_key:scope},create:{...scope,value:id},update:{value:id,updatedAt:new Date()}});
}
async function list(tx:Tx,companyId:string,kind:Kind){
  const where={companyId},orderBy={name:"asc" as const};
  switch(kind){
    case "categories":return tx.itemCategory.findMany({where,orderBy,select:{id:true,name:true}});
    case "units":return tx.unit.findMany({where,orderBy,select:{id:true,name:true,code:true,decimalPlaces:true}});
    case "warehouses":return tx.warehouse.findMany({where,orderBy,select:{id:true,name:true,location:true,isDefault:true}});
    case "departments":return (await departments(tx,companyId)).data.departments.map(name=>({id:name,name}));
    case "employees":return tx.employee.findMany({where,orderBy,select:{id:true,name:true,code:true,active:true,department:true,userId:true}});
    case "resources":return (await tx.resource.findMany({where,orderBy})).map(({companyId,kind,...r})=>({...r,resourceType:kind}));
    default:return presets(tx,companyId,kind);
  }
}
async function save(tx:Tx,companyId:string,userId:string,data:z.infer<typeof input>,id:string|undefined,version:string){
  const kind=data.kind;
  await tx.$queryRaw`SELECT id FROM companies WHERE id=${companyId}::uuid FOR UPDATE`;
  const rows=await list(tx,companyId,kind);
  const old=rows.find(r=>r.id===id);
  if(id)check(old&&tag(old)===version,"Record changed or unavailable. Refresh and try again.");
  const same=(a:string,b:string)=>a.trim().toUpperCase()===b.trim().toUpperCase();
  check(!rows.some(r=>r.id!==id&&("code" in data?"code" in r&&same(String(r.code),data.code):same(r.name,data.name))),"This name or code already exists.");
  if(old&&"code" in old&&"code" in data)check(same(String(old.code),data.code),"Codes cannot be changed.");
  const where={companyId,id:id!};
  switch(kind){
    case "categories":{
      const name=data.name;
      return id?tx.itemCategory.update({where,data:{name}}):tx.itemCategory.create({data:{companyId,name}});
    }
    case "units":{
      const {name,decimalPlaces,code}=data;
      if(id&&old&&"decimalPlaces" in old&&old.decimalPlaces!==decimalPlaces)
        check(!await tx.item.count({where:{companyId,unitId:id}}),"Precision is locked for units already assigned to items.");
      return id?tx.unit.update({where,data:{name,decimalPlaces}}):tx.unit.create({data:{companyId,name,code,decimalPlaces}});
    }
    case "warehouses":{
      const {name,location}=data;
      if(old&&"isDefault" in old&&old.isDefault)check(data.isDefault,"Choose a different default warehouse first.");
      const row=id?await tx.warehouse.update({where,data:{name,location}}):await tx.warehouse.create({data:{companyId,name,location}});
      if(data.isDefault||!rows.length)await setDefault(tx,companyId,row.id);
      return row;
    }
    case "departments":{
      check(!id,"Use Project Configuration for department changes.");
      const {version,data:config}=await departments(tx,companyId);
      const next=configuration.parse({...config,departments:[...config.departments,data.name]});
      await tx.projectConfig.create({data:{companyId,version:version+1,actor:userId,data:next as Prisma.InputJsonValue}});
      return {id:data.name};
    }
    case "employees":{
      const {kind,...fields}=data;
      check((await departments(tx,companyId)).data.departments.includes(fields.department),"Choose a current department.");
      if(fields.userId)check(await tx.user.findFirst({where:{companyId,id:fields.userId,isActive:true}}),"Choose an active company user.");
      if(id&&!fields.active)check(!await tx.resource.count({where:{companyId,employeeId:id,active:true}}),"Deactivate the linked resource first.");
      return id?tx.employee.update({where,data:fields}):tx.employee.create({data:{companyId,...fields}});
    }
    case "resources":{
      const {kind,resourceType,...rest}=data;
      check((resourceType==="Employee")===!!rest.employeeId,"Select an employee only for an employee resource.");
      if(rest.employeeId)check(await tx.employee.findFirst({where:{companyId,id:rest.employeeId,...(rest.active?{active:true}:{})}}),"Employee unavailable.");
      const fields={...rest,kind:resourceType};
      return id?tx.resource.update({where,data:fields}):tx.resource.create({data:{companyId,...fields}});
    }
    default:{
      const value=preset.parse(data);
      return id?tx.applicationSetting.update({where,data:{value,updatedAt:new Date()}}):
        tx.applicationSetting.create({data:{companyId,category:kind,key:data.code,value}});
    }
  }
}

export function masters(db:PrismaClient){
  const router=Router();
  const handle:RequestHandler=async(req,res)=>{
    const {companyId,userId,permissions:p,moduleAdmin}=req.smartbizAuth!;
    const kind=req.params.kind as Kind;
    const write=req.method!=="GET"&&req.method!=="HEAD";
    const change=req.method==="PUT";
    const action=change?"edit":"create";
    const staff=["employees","resources"].includes(kind);
    const denied=()=>res.status(403).json({error:"Master access denied."});
    if(!kinds.includes(kind)||!p.has("Masters:view")||(write&&!p.has("Masters:"+action)))return denied();
    if(staff&&(!moduleAdmin||!p.has("Settings:view")))return denied();
    if(kind==="departments"&&write&&!p.has("Projects:configure"))return denied();
    try{
      if(staff&&!await workforceReady(db))return denied();
      if(!write){
        const records=await list(db,companyId,kind);
        const options=kind==="employees"?{
          departments:(await departments(db,companyId)).data.departments,
          users:await db.user.findMany({where:{companyId,isActive:true},select:{id:true,fullName:true},orderBy:{fullName:"asc"}})
        }:kind==="resources"?{employees:await list(db,companyId,"employees")}:{};
        return res.json({records:records.map(r=>({...r,version:tag(r)})),...options});
      }
      const id=change?z.string().uuid().parse(req.params.id):undefined;
      const data=input.parse({...req.body,kind});
      if(!change&&data.kind==="warehouses"&&data.isDefault&&!p.has("Masters:edit"))return denied();
      const version=req.get("If-Match")||"";
      const saved=await db.$transaction(async tx=>{
        const {id:entityId}=await save(tx,companyId,userId,data,id,version);
        await tx.auditLog.create({data:{companyId,actorUserId:userId,entityType:"Master",entityId,action:"master."+action,details:{kind}}});
        return entityId;
      });
      return res.status(change?200:201).json({id:saved});
    }catch(e){
      if(e instanceof Conflict)return res.status(409).json({error:e.message});
      if(e instanceof z.ZodError)return res.status(400).json({error:"Check "+e.issues[0].path.join(".")+" "+e.issues[0].message});
      if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==="P2002")return res.status(409).json({error:"This code, name or link is already in use."});
      return res.status(503).json({error:"Master data unavailable. Check the database migration and retry."});
    }
  };
  router.get("/:kind",handle);
  router.post("/:kind",handle);
  router.put("/:kind/:id",handle);
  return router;
}
