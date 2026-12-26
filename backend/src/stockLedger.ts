import {Prisma} from "@prisma/client";
import {z} from "zod";
import {check} from "./projects/business";
import type {Auth} from "./projects/ledger";

type Tx=Prisma.TransactionClient;
const D=Prisma.Decimal;
export const tracking=z.object({
  lot:z.string().trim().max(64).toUpperCase().default(""),
  serial:z.string().trim().max(80).toUpperCase().default(""),
  expiry:z.string().date().nullable().default(null)
}).strict();
export type Trace=z.infer<typeof tracking>;
export const plain:Trace={lot:"",serial:"",expiry:null};
export async function inventoryReady(tx:Tx){
  const [r]=await tx.$queryRaw<{ok:boolean}[]>`SELECT to_regclass('public.inventory_positions') IS NOT NULL AS ok`;
  return r.ok;
}
export async function lockPosition(tx:Tx,c:string,item:string,warehouse:string){
  await tx.$executeRaw`INSERT INTO stock_balances(company_id,item_id,warehouse_id,quantity)
    VALUES(${c}::uuid,${item}::uuid,${warehouse}::uuid,0) ON CONFLICT DO NOTHING`;
  const [locked]=await tx.$queryRaw<{quantity:Prisma.Decimal}[]>`SELECT quantity FROM stock_balances
    WHERE company_id=${c}::uuid AND item_id=${item}::uuid AND warehouse_id=${warehouse}::uuid FOR UPDATE`;
  return locked.quantity;
}
export async function position(tx:Tx,c:string,item:string,warehouse:string,t:Trace){
  const [row]=await tx.$queryRaw<{qty:Prisma.Decimal;free:Prisma.Decimal;expiry:string|null}[]>`
    SELECT on_hand qty,available free,expiry::text expiry FROM inventory_positions
    WHERE company_id=${c}::uuid AND item_id=${item}::uuid AND warehouse_id=${warehouse}::uuid
      AND lot_code=${t.lot} AND serial_code=${t.serial}`;
  return row??{qty:new D(0),free:new D(0),expiry:null};
}
export async function businessDate(tx:Tx,c:string){
  const zone=(await tx.companySettings.findUnique({where:{companyId:c}}))?.timezone||"Asia/Kolkata";
  return new Intl.DateTimeFormat("sv-SE",{timeZone:zone}).format(new Date());
}
export async function receiptTrace(tx:Tx,c:string,id:string):Promise<Trace>{
  if(!await inventoryReady(tx))return plain;
  const [row]=await tx.$queryRaw<Trace[]>`SELECT lot_code lot,serial_code serial,expiry::text expiry
    FROM inventory_transactions WHERE company_id=${c}::uuid AND id=${id}::uuid AND reference_type='GRN'`;
  check(row,"Receipt movement unavailable.",409);
  return row;
}

// All postings run inside their caller's transaction. Unallocated outflows must respect both reservation sources.
export async function stock(
  tx:Tx,a:Auth,reference:string|null,item:string,warehouse:string,delta:Prisma.Decimal,cost:Prisma.Decimal,
  kind:string,source:string,unreserved=false,referenceType:"QUALITY"|"MAINTENANCE"|"PRODUCTION"|"SALES"|"PROJECT"|"GRN"|"INVENTORY"|"OPENING_BALANCE"="PROJECT",t:Trace=plain
){
  const c=a.companyId;
  check(!delta.isZero()&&delta.decimalPlaces()<=3,"Enter a non-zero quantity with at most three decimal places.");
  const balance=await lockPosition(tx,c,item,warehouse);
  check(balance.add(delta).gte(0),"Insufficient available warehouse stock.",409);
  const ready=await inventoryReady(tx);
  const tracked=!!(t.serial||t.lot||t.expiry);
  check(!tracked||ready,"Tracking is unavailable until Inventory is installed.",409);
  check(!t.expiry||t.lot,"An expiry date requires a lot number.");
  check(!t.serial||delta.abs().eq(1),"Post one piece per serial number.");
  if(t.serial && delta.gt(0) && ["PRODUCTION_OUTPUT","SALES_RETURN"].includes(kind)){
    const present=await tx.$queryRaw<unknown[]>`SELECT 1 FROM inventory_positions WHERE company_id=${c}::uuid AND item_id=${item}::uuid AND serial_code=${t.serial} AND on_hand>0`;
    check(!present.length,"Serial already in stock.",409);
  }
  if(t.lot){
    const [previous]=await tx.$queryRaw<{expiry:string|null}[]>`SELECT expiry::text expiry FROM inventory_transactions
      WHERE company_id=${c}::uuid AND item_id=${item}::uuid AND lot_code=${t.lot} LIMIT 1`;
    check(!previous||previous.expiry===t.expiry,"The lot already has a different expiry date.",409);
  }
  if(delta.lt(0)){
    if(ready){
      const bucket=await position(tx,c,item,warehouse,t);
      check(bucket.expiry===t.expiry,"Select the current expiry for this lot.",409);
      check((unreserved?bucket.free:bucket.qty).add(delta).gte(0),"Insufficient available warehouse stock.",409);
    }else if(unreserved){
      const sum=await tx.projectCost.aggregate({where:{companyId:c,itemId:item,warehouseId:warehouse},_sum:{reserved:true}});
      check(balance.add(delta).gte(sum._sum.reserved??0),"Insufficient available warehouse stock.",409);
    }
  }
  if(t.expiry&&["MATERIAL_RECEIPT","MATERIAL_ISSUE","PURCHASE_RECEIPT","PRODUCTION_ISSUE","PRODUCTION_OUTPUT","SALES_DISPATCH"].includes(kind))
    check(t.expiry>=await businessDate(tx,c),"Expired stock cannot be received or issued.");
  await tx.$executeRaw`UPDATE stock_balances SET quantity=quantity+${delta},updated_at=now()
    WHERE company_id=${c}::uuid AND item_id=${item}::uuid AND warehouse_id=${warehouse}::uuid`;
  const fields=tracked?Prisma.sql`,lot_code,serial_code,expiry`:Prisma.empty;
  const values=tracked?Prisma.sql`,${t.lot},${t.serial},${t.expiry}::date`:Prisma.empty;
  await tx.$executeRaw`INSERT INTO inventory_transactions(id,company_id,item_id,warehouse_id,quantity_delta,unit_cost,transaction_type,reference_type,reference_id,created_by${fields})
    VALUES(${source}::uuid,${c}::uuid,${item}::uuid,${warehouse}::uuid,${delta},${cost},${kind},${referenceType},${reference}::uuid,${a.userId}::uuid${values})`;
}
