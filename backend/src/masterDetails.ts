import {Prisma,PrismaClient} from "@prisma/client";
import {Router} from "express";
import {z} from "zod";
import {sha256} from "./security";

export class PartnerConflict extends Error {}

// All name-based order and directory creation paths take the same lock.
// Existing historical names are left intact. Ambiguous names require an explicit ID.
export async function findPartner(tx:Prisma.TransactionClient,companyId:string,kind:"supplier"|"customer",name:string){
  const table=kind==="supplier"?Prisma.sql`suppliers`:Prisma.sql`customers`;
  await tx.$queryRaw`SELECT id FROM companies WHERE id=${companyId}::uuid FOR UPDATE`;
  const rows=await tx.$queryRaw<{id:string;active:boolean}[]>`SELECT id,is_active AS active FROM ${table}
    WHERE company_id=${companyId}::uuid AND lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g')))=
    lower(btrim(regexp_replace(${name},'[[:space:]]+',' ','g'))) LIMIT 2`;
  if(rows.length>1||rows[0]&&!rows[0].active)
    throw new PartnerConflict("This name is ambiguous or inactive. Choose an active "+kind+" from the directory.");
  return rows[0];
}

const prices=z.object({
  minimumStock:z.string().regex(/^\d{1,15}(\.\d{1,3})?$/,"Enter a non-negative quantity with up to three decimal places."),
  sellingPrice:z.string().regex(/^\d{1,14}(\.\d{1,4})?$/,"Enter a non-negative price with up to four decimal places.").refine(v=>/^\d{1,14}(\.\d{1,4})?$/.test(v)&&new Prisma.Decimal(v).lte("999999999999"),"Price exceeds the sales order limit.")
}).strict();
const contact=z.object({
  contactPerson:z.string().trim().max(120),phone:z.string().trim().max(30),
  email:z.string().trim().email().max(160).or(z.literal("")),address:z.string().trim().max(2000)
}).strict();
const kinds=z.enum(["items","suppliers","customers"]);
const select={contactPerson:true,phone:true,email:true,address:true};
type Kind=z.infer<typeof kinds>;
async function read(tx:Prisma.TransactionClient,kind:Kind,companyId:string,id:string){
  const where={companyId,id,isActive:true};
  if(kind==="items"){
    const item=await tx.item.findFirst({where,select:{minimumStock:true,sellingPrice:true}});
    return item&&{minimumStock:item.minimumStock.toString(),sellingPrice:item.sellingPrice.toString()};
  }
  const row=kind==="customers"?await tx.customer.findFirst({where,select}):await tx.supplier.findFirst({where,select});
  return row&&{contactPerson:row.contactPerson??"",phone:row.phone??"",email:row.email??"",address:row.address??""};
}
export function masterDetails(db:PrismaClient){
  const router=Router();
  router.route("/:kind/:id/details").all(async(req,res)=>{
    const {companyId,userId,permissions}=req.smartbizAuth!;
    const write=req.method==="PUT";
    if(!write&&req.method!=="GET")return res.sendStatus(405);
    if(!permissions.has("Masters:view")||(write&&!permissions.has("Masters:edit")))
      return res.status(403).json({error:"Master access denied."});
    res.set("Cache-Control","private, no-store");
    try{
      const kind=kinds.parse(req.params.kind),id=z.string().uuid().parse(req.params.id);
      const result=await db.$transaction(async tx=>{
        if(write)await tx.$queryRaw`SELECT id FROM companies WHERE id=${companyId}::uuid FOR UPDATE`;
        const fields=await read(tx,kind,companyId,id);
        if(!fields)return {status:404,body:{error:"Record unavailable."}};
        const version=sha256(JSON.stringify([companyId,kind,id,fields]));
        if(!write)return {status:200,body:{fields,version}};
        if(req.get("If-Match")!==version)return {status:409,body:{error:"Someone changed this record. Reload the latest values before editing."}};
        const where={companyId,id,isActive:true};
        if(kind==="items"){
          const data=prices.parse(req.body);
          await tx.item.update({where,data});
        }else{
          const v=contact.parse(req.body);
          const data={contactPerson:v.contactPerson||null,phone:v.phone||null,email:v.email||null,address:v.address||null};
          if(kind==="customers")await tx.customer.update({where,data});
          else await tx.supplier.update({where,data});
        }
        const saved=await read(tx,kind,companyId,id);
        const changed=Object.keys(fields).filter(key=>Reflect.get(fields,key)!==Reflect.get(saved!,key));
        if(changed.length)await tx.auditLog.create({data:{companyId,actorUserId:userId,entityType:"Master",entityId:id,
          action:"master.edit",details:{kind,changed}}});
        return {status:200,body:{id}};
      });
      return res.status(result.status).json(result.body);
    }catch(e){
      if(e instanceof z.ZodError)return res.status(400).json({error:e.issues[0].message});
      return res.status(503).json({error:"Could not access master details. Please retry."});
    }
  });
  return router;
}
