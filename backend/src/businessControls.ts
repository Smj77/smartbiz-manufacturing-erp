import {Prisma} from "@prisma/client";
import {z} from "zod";
import {Auth,D} from "./projects/ledger";
import {check} from "./projects/business";
import {businessDate} from "./stockLedger";

type Tx=Prisma.TransactionClient;
const id=z.string().uuid().toLowerCase(),date=z.string().date(),note=z.string().trim().min(1).max(500);
const base=z.object({request:id,reference:z.string().trim().min(1).max(40).toUpperCase()}).strict();
const linked=base.extend({parent:id});
const cash=z.string().regex(/^\d{1,10}(\.\d{1,2})?$/);
export const controls=z.discriminatedUnion("action",[
  base.extend({action:z.literal("Attendance"),employee:id,date}),
  base.extend({action:z.literal("Leave"),employee:id,date,paid:z.enum(["Paid","Unpaid"]),description:note}),
  base.extend({action:z.literal("Payroll"),employee:id,month:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    dailyRate:cash.refine(v=>Number(v)>0),allowance:cash,deduction:cash}),
  base.extend({action:z.literal("Request"),description:note,due:date,reviewer:id,approver:id}),
  linked.extend({action:z.literal("Review"),description:note}),
  linked.extend({action:z.literal("Approve"),description:note}),
  linked.extend({action:z.literal("Reject"),description:note}),
  base.extend({action:z.literal("Branch"),warehouse:id,description:note}),
  linked.extend({action:z.literal("Access"),member:id,access:z.enum(["Grant","Revoke"])})
]);
type Control=z.infer<typeof controls>;
export function eligibleReviewers(companyId:string):Prisma.UserWhereInput{
  return {companyId,isActive:true,AND:["view","create","approve"].map(action=>({
    roles:{some:{companyId,role:{isActive:true,companyId,permissions:{some:{companyId,
      permission:{companyId,module:"Workflow",action}}}}}}
  }))};
}
type Entry={id:string;reference:string;action:string;actor:string;details:Record<string,string>};

export async function transferAccess(tx:Tx,a:Auth,source:string,destination:string){
  const c=a.companyId;
  const restricted=await tx.$queryRaw<unknown[]>`SELECT 1 FROM operating_events b
    WHERE b.company_id=${c}::uuid AND b.area='branches' AND b.action='Branch'
      AND b.details->>'warehouse' IN (${source},${destination}) AND (
        SELECT g.details->>'access' FROM operating_events g WHERE g.company_id=b.company_id
          AND g.area='branches' AND g.action='Access' AND g.details->>'parent'=b.id::text
          AND g.details->>'member'=${a.userId} ORDER BY g.created_at DESC,g.id DESC LIMIT 1
      ) IS DISTINCT FROM 'Grant' LIMIT 1`;
  check(!restricted.length,"Branch transfer permission required at both locations.",403);
}

export async function controlDetails(tx:Tx,a:Auth,x:Control,area:string){
  const companyId=a.companyId;
  const today=await businessDate(tx,companyId);
  const person=async(user:string)=>{
    const where=x.action==="Request"?eligibleReviewers(companyId):{companyId,isActive:true};
    const found=await tx.user.findFirst({where:{...where,id:user}});
    check(found,"Select an active company user.");
    return found.fullName;
  };
  if("employee" in x){
    const [staff]=await tx.$queryRaw<{name:string}[]>`SELECT name FROM employees WHERE company_id=${companyId}::uuid AND active AND id=${x.employee}::uuid`;
    check(staff,"Select active staff.");
    const month=x.action==="Payroll"?x.month:x.date.slice(0,7);
    const days=await tx.$queryRaw<Entry[]>`SELECT action,details FROM operating_events WHERE company_id=${companyId}::uuid AND area='payroll'
      AND details->>'employee'=${x.employee} AND coalesce(details->>'month',left(details->>'date',7))=${month}`;
    check(!days.some(d=>d.action==="Payroll"),"Payroll is already finalized for this month.",409);
    if(x.action==="Payroll"){
      check(a.permissions.has("Payroll:approve"),"Payroll approval required.",403);
      check(month<today.slice(0,7),"Finish the calendar month first.");
      const paidDays=days.filter(d=>d.action==="Attendance"||d.details.paid==="Paid").length;
      const gross=new D(x.dailyRate).mul(paidDays).add(x.allowance),net=gross.sub(x.deduction);
      check(days.length&&net.gte(0),"Check attendance and deductions.");
      return {staff:staff.name,paidDays:String(paidDays),gross:gross.toFixed(2),net:net.toFixed(2)};
    }
    check(x.action==="Leave"||x.date<=today,"Attendance cannot be recorded in advance.");
    check(!days.some(d=>d.details.date===x.date),"Day already recorded.",409);
    return {staff:staff.name};
  }
  if(x.action==="Branch"){
    check(a.permissions.has("Branches:approve"),"Branch approval required.",403);
    const wh=await tx.warehouse.findFirst({where:{companyId,id:x.warehouse}});
    check(wh,"Select a company warehouse.");
    return {location:wh.name};
  }
  if(x.action==="Request"){
    check(new Set([a.userId,x.reviewer,x.approver]).size===3,"Choose two other, distinct reviewers.");
    return {first:await person(x.reviewer),final:await person(x.approver)};
  }
  const [parent]=await tx.$queryRaw<Entry[]>`SELECT * FROM operating_events WHERE company_id=${companyId}::uuid AND area=${area} AND id=${x.parent}::uuid`;
  check(parent,"Source unavailable.",404);
  if(x.action==="Access"){
    check(a.permissions.has("Branches:approve"),"Branch approval required.",403);
    check(parent.action==="Branch","Select a branch.");
    return {source:parent.reference,user:await person(x.member)};
  }
  check(a.permissions.has("Workflow:approve"),"Approval permission required.",403);
  check(parent.action==="Request","Select a request.");
  const children=await tx.$queryRaw<Entry[]>`SELECT action FROM operating_events WHERE company_id=${companyId}::uuid AND area='workflow' AND details->>'parent'=${x.parent}`;
  check(!children.some(d=>d.action!=="Review"),"Decision already recorded.",409);
  const reviewed=children.length>0;
  check(x.action==="Reject"||x.action===(reviewed?"Approve":"Review"),"Complete approvals in order.",409);
  const designated=reviewed?parent.details.approver:parent.details.reviewer;
  const escalated=parent.details.due<today && a.moduleAdmin &&
    ![parent.actor,parent.details.reviewer,parent.details.approver].includes(a.userId);
  if(escalated){
    const previous=await tx.$queryRaw<unknown[]>`SELECT 1 FROM operating_events WHERE company_id=${companyId}::uuid AND area='workflow'
      AND details->>'parent'=${x.parent} AND actor=${a.userId}::uuid`;
    check(!previous.length,"An independent final approver is required.",403);
  }
  check(a.userId===designated||escalated,"Only the assigned reviewer can act.",403);
  return {source:parent.reference,escalated:escalated?"Yes":"No"};
}
