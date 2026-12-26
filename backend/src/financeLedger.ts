import {Prisma} from "@prisma/client";
import {D} from "./projects/ledger";
import {check} from "./projects/business";
import {businessDate} from "./stockLedger";

type Tx=Prisma.TransactionClient;
type Row={id:string;action:string;reference:string;day:string;details:Record<string,string>};
export const reservedAccounts=["ERP RECEIVABLES","ERP SALES","ERP OUTPUT GST","ERP BANK","ERP RETAINED EARNINGS"];

// Derive both legs from the source record, including existing sales before upgrade.
export async function ledger(tx:Tx,c:string){
  const settings=await tx.companySettings.findUnique({where:{companyId:c}});
  const zone=settings?.timezone||"Asia/Kolkata";
  const rows=await tx.$queryRaw<Row[]>`SELECT id,action,reference,details,
    coalesce(details->>'date',to_char(created_at AT TIME ZONE ${zone},'YYYY-MM-DD')) AS "day"
    FROM operating_events WHERE company_id=${c}::uuid AND
    (area='finance' OR (area='sales' AND action IN ('Invoice','CreditNote','Collect'))) ORDER BY created_at,id`;
  const through=rows.filter(r=>r.action==="CloseYear").map(r=>r.day).sort().pop()||"";
  const accounts=new Map<string,{account:string;kind:string;balance:Prisma.Decimal}>();
  const taxes=new Map<string,Prisma.Decimal>();
  const matched=new Set(rows.filter(r=>r.action==="BankMatch").map(r=>r.details.collection));
  const receipts=rows.filter(r=>r.action==="Collect"&&!matched.has(r.id)).map(r=>({
    id:r.id,reference:r.reference,day:r.day,amount:r.details.amount
  }));
  for(const {action,details:d,day} of rows){
    function add(account:string,kind:string,value:Prisma.Decimal){
      if(day<=through && (kind==="Income"||kind==="Expense")){
        account="ERP RETAINED EARNINGS"; kind="Equity";
      }
      const key=kind+"|"+account;
      accounts.set(key,{account,kind,balance:(accounts.get(key)?.balance||new D(0)).add(value)});
    }
    if(action==="Invoice"||action==="CreditNote"){
      const sign=action==="Invoice"?1:-1;
      const gross=new D(d.amount).mul(sign), tax=new D(d.taxAmount||0).mul(sign);
      add("ERP RECEIVABLES","Asset",gross);
      add("ERP SALES","Income",tax.sub(gross));
      add("ERP OUTPUT GST","Liability",tax.neg());
      const month=day.slice(0,7);
      taxes.set(month,(taxes.get(month)||new D(0)).add(tax));
    }else if(action==="Collect"){
      add("ERP BANK","Asset",new D(d.amount));
      add("ERP RECEIVABLES","Asset",new D(d.amount).neg());
    }else if(action==="Journal"||action==="Expense"){
      add(d.debit,d.debitClass,new D(d.amount));
      add(d.credit,d.creditClass,new D(d.amount).neg());
    }
  }
  return {through,receipts,taxes,balances:[...accounts.values()].map(r=>({...r,balance:r.balance.toFixed(2)})),
    startMonth:settings?.financialYearStartMonth||4};
}

export async function reconcile(tx:Tx,c:string,x:
  {action:"BankMatch";collection:string;statementAmount:string;date:string} |
  {action:"GstCheck";month:string;declared:string} |
  {action:"CloseYear";date:string}){
  const book=await ledger(tx,c);
  const today=await businessDate(tx,c);
  if(x.action==="BankMatch"){
    const payment=book.receipts.find(r=>r.id===x.collection);
    check(payment&&new D(payment.amount).eq(x.statementAmount),"Select an unmatched receipt for the exact bank amount.",409);
    check(x.date<=today,"Future statement date.");
    return {receipt:payment.reference};
  }
  if(x.action==="GstCheck"){
    const total=book.taxes.get(x.month)||new D(0);
    return {bookTax:total.toFixed(2),difference:total.sub(x.declared).toFixed(2)};
  }
  const next=new Date(x.date+"T00:00:00Z");
  next.setUTCDate(next.getUTCDate()+1);
  check(next.getUTCDate()===1 && next.getUTCMonth()+1===book.startMonth &&
    x.date<today && x.date>book.through,"Select an elapsed, open financial year end.",409);
  check(!book.receipts.some(r=>r.day<=x.date),"Reconcile outstanding receipts first.",409);
  return {closedThrough:x.date};
}
