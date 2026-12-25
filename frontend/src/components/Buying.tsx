import {useEffect,useState,type FormEvent,type ReactNode} from "react";
import {Alert,Box,Button,Card,Checkbox,Chip,Dialog,DialogActions,DialogContent,DialogTitle,FormControlLabel,LinearProgress,MenuItem,Stack,TextField,Typography} from "@mui/material";
import Refresh from "@mui/icons-material/Refresh";
import {useNavigate} from "react-router-dom";
import {url} from "../navigation/registry";

type Option={id:string;name:string};
type Request=Option&{requester:string;reviewer?:string;awardReason?:string;number:string;quantity:string;unit:string;status:string;purpose:string;required:string;actor:string;decision?:string;rfq?:string;orderId?:string;orderNumber?:string};
type Offer=Option&{version:string;late:boolean;premium:string|null;pending:number;request:string;total:string|null;reference:string;delivery:string;selected:boolean;rate:string;tax:string};
type Line=Option&{expected?:string;number:string;vendor:string;quantity:string;available:string;unit:string;currency:string;warehouse?:string;rate:string};
type Receipt=Line&{grn:string;line:string;net:string;received:string;amount:string;location:string;invoiced:boolean;date:string};
type Invoice=Option&{bucket:string;paid:string;orderNumber:string;grn:string;reference:string;amount:string;balance:string;currency:string;due:string};
type Data={
  exportable:boolean;actions:string[];currency:string;today:string;me:string;items:(Option&{itemCode:string;unit:{code:string}})[];
  suppliers:Option[];warehouses:Option[];requests:Request[];quotes:Offer[];lines:Line[];receipts:Receipt[];
  returns:{grn:string;number:string;quantity:string;reason:string;date:string}[];
  balances:{currency:string;outstanding:string;dueToday:string;overdue:string}[];
  invoices:Invoice[];payments:{name:string;reference:string;invoice:string;date:string;amount:string;currency:string}[];
};
const labels={request:"Submit requisition",review:"Review requisition",rfq:"Create RFQ",quote:"Record quotation",award:"Create draft PO",
  receive:"Post receipt",return:"Return for replacement",invoice:"Record invoice",pay:"Record payment"};
type Action=keyof typeof labels;
type Draft={offer?:Offer;action:Action;key:string;id?:string;caption:string;suppliers:string[];warehouse?:string;fixed?:boolean;maximum?:string;amount?:string};
const money=(amount:string,currency:string)=>currency+" "+Number(amount).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
const paths:Record<string,string>={requisitions:"Requisitions",rfqs:"RFQs",quotations:"Quotations",comparison:"Compare","goods-receipts":"Receipts",returns:"Returns",invoices:"Invoices",payments:"Payments","purchase-reports":"Reports"};

export function Buying({section,tracking}:{section:string;tracking:boolean}){
  const navigate=useNavigate();
  const [data,set]=useState<Data>(),[tick,refresh]=useState(0),[query,filter]=useState("");
  const [draft,edit]=useState<Draft>(),[error,fail]=useState(""),[busy,wait]=useState(false),[message,notice]=useState("");
  const [queue,choose]=useState("All");
  const report=section==="purchase-reports";
  useEffect(()=>{
    const controller=new AbortController();
    set(undefined);fail("");
    fetch("/api/procurement",{signal:controller.signal}).then(async r=>{
      const body=await r.json();
      if(!r.ok)throw Error(body.error);
      if(!controller.signal.aborted)set(body);
    }).catch(e=>{if(!controller.signal.aborted)fail(e.message)});
    return ()=>controller.abort();
  },[tick]);
  async function post(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!draft||busy)return;
    const {lot,serial,expiry,...fields}=Object.fromEntries(new FormData(e.currentTarget));
    const body={...fields,...(tracking&&draft.action==="receive"&& (lot||serial||expiry)?{tracking:{lot,serial,expiry:expiry||null}}:{}),action:draft.action,id:draft.id,key:draft.key,
      suppliers:draft.suppliers,version:draft.offer?.version,expectedBalance:draft.action==="pay"?draft.maximum:undefined};
    fail("");wait(true);
    try{
      const r=await fetch("/api/procurement",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result=await r.json();
      if(!r.ok)throw Error(result.error);
      notice(result.number+" saved.");edit(undefined);filter("");refresh(n=>n+1);
      if(draft.action==="award")navigate(url("View Purchase Order",result.id));
    }catch(e){fail((e as Error).message)}finally{wait(false)}
  }
  if(!data)return error?<Alert severity="error" action={<Button onClick={()=>refresh(n=>n+1)}>Retry</Button>}>{error}</Alert>:<LinearProgress/>;
  const d=data,can=(action:Action)=>d.actions.includes(action);
  function action(a:Action,caption:string,id?:string,options:Partial<Draft>={}){
    return !report&&can(a)?<Button variant={a==="request"?"contained":"outlined"} size="small" onClick={()=>{
      fail("");notice("");edit({action:a,caption,id,key:crypto.randomUUID(),suppliers:[],...options});
    }}>{labels[a]}</Button>:null;
  }
  function row(key:string,title:string,info:string,badge:string,button?:ReactNode){
    if(!(title+" "+info+" "+badge).toLowerCase().includes(query.trim().toLowerCase()))return null;
    return <Stack key={key} direction="row" gap={1.5} flexWrap="wrap" alignItems="center" sx={{p:2,borderTop:"1px solid",borderColor:"divider",breakInside:"avoid"}}>
      <Box flex="1 1 220px" minWidth={0} sx={{overflowWrap:"anywhere"}}><Typography fontWeight={650}>{title}</Typography>
        <Typography variant="body2" color="text.secondary">{info}</Typography></Box>
      <Chip size="small" label={badge} variant="outlined" sx={{height:"auto",maxWidth:"100%","& .MuiChip-label":{whiteSpace:"normal",py:.5}}}/>
      {button}
    </Stack>
  }
  function group(title:string,rows:ReactNode[]){
    const found=rows.filter(Boolean);
    return <Card variant="outlined" key={title}><Typography sx={{px:2,py:1.5,bgcolor:"action.hover"}} variant="subtitle1" fontWeight={700}>{title} ({found.length})</Typography>
      {found.length?found:<Typography p={2} color="text.secondary">{query?"No matching records.":"No records in this stage."}</Typography>}</Card>
  }
  const a=draft?.action;
  const amountField=(name:string,label:string,step:string,max?:string,value?:string)=><TextField name={name} label={label} type="number" required defaultValue={value}
    inputProps={{step,min:name==="tax"?0:step,max}}/>;
  const select=(name:string,label:string,values:Option[],initial="")=><TextField required select name={name} label={label} defaultValue={initial}>
    {values.map(v=><MenuItem key={v.id} value={v.id}>{v.name}</MenuItem>)}</TextField>;
  const financial=can("invoice")||can("pay");
  const description=(r:Request)=>r.number+" / "+r.name+" / "+r.quantity+" "+r.unit;
  const reviewable=(r:Request)=>r.status==="Submitted"&&d.me!==r.actor&&can("review");
  const late=(l:Line)=>!!l.expected&&l.expected<d.today;
  const due=(i:Invoice)=>+i.balance>0&&i.due<d.today;
  const requests=d.requests.filter(r=>queue==="All"||(queue==="My reviews"?reviewable(r):r.status===queue));
  const lines=d.lines.filter(l=>queue==="All"||(queue==="Overdue"?late(l):l.expected===d.today));
  const invoices=d.invoices.filter(i=>queue==="All"||(queue==="Overdue"?due(i):queue==="Unpaid"?+i.balance>0:i.bucket===queue));
  const options=section==="requisitions"?["All",...(can("review")?["My reviews"]:[]),"Submitted","Approved","Rejected","Quoted","Ordered"]:
    section==="goods-receipts"?["All","Overdue","Due today"]:
    ["invoices","payments"].includes(section)?["All","Unpaid","Overdue","Due today","Upcoming","Paid"]:[];
  const showBalances=financial&&(report||section==="invoices"||section==="payments");
  const premium=(q:Offer)=>q.premium!==null&&+q.premium>0?money(q.premium,d.currency)+" above lowest":"Lowest total";
  return <Stack gap={2} sx={{"@media print":{"& button, & .tools":{display:"none"},"& .MuiCard-root":{overflow:"visible"}}}}>
    <Stack className="tools" direction="row" flexWrap="wrap" gap={.5}>
      {Object.entries(paths).filter(([k])=>k==="payments"?can("pay"):k!=="invoices"||financial).map(([k,v])=>
        <Button key={k} size="small" variant={section===k?"contained":"text"} onClick={()=>navigate("/procurement/"+k)}>{v}</Button>)}
    </Stack>
    <Stack className="tools" direction="row" gap={1} flexWrap="wrap" alignItems="center">
      <TextField size="small" label="Search records" value={query} onChange={e=>filter(e.target.value)}/>
      {!!options.length&&<TextField select label="Show records" size="small" value={queue} sx={{minWidth:155}} onChange={e=>choose(e.target.value)}>
        {options.map(k=><MenuItem key={k} value={k}>{k}</MenuItem>)}
      </TextField>}
      <Button startIcon={<Refresh/>} onClick={()=>refresh(n=>n+1)}>Refresh</Button>
      {section==="requisitions"&&action("request","Request material for purchase")}
      {report&&d.exportable&&<>
        <Button variant="outlined" onClick={()=>window.print()}>Print / PDF</Button>
        <Button href="/api/procurement/export" variant="outlined">Excel (all records)</Button>
      </>}
    </Stack>
    {message&&<Alert severity="success">{message}</Alert>}
    {report&&<Stack direction="row" flexWrap="wrap" gap={1}>
      <Chip label={d.requests.filter(r=>r.status==="Submitted").length+" awaiting approval"}/>
      <Chip label={d.lines.length+" open general PO lines"}/>

    </Stack>}
    {showBalances&&d.balances.map(b=><Card key={b.currency} variant="outlined" sx={{p:2}}>
      <Stack direction="row" gap={3} flexWrap="wrap">
        {[["Supplier outstanding",b.outstanding],["Due today",b.dueToday],["Overdue",b.overdue]].map(([title,value])=>
          <Box flex="1 1 160px" key={title}>
            <Typography variant="body2" color="text.secondary">{title}</Typography>
            <Typography fontSize={20} fontWeight={700} color={title==="Overdue"&&+value>0?"warning.dark":"text.primary"}>{money(value,b.currency)}</Typography>
          </Box>)}
      </Stack>
      <Typography variant="caption" color="text.secondary">All supplier invoices in {b.currency} as of {d.today}. Filters apply to records below.</Typography>
    </Card>)}
    {(section==="requisitions"||report)&&group("Purchase requisitions",requests.map(r=>row(r.id,description(r),r.purpose+" / Required "+r.required+
      " / Requested by "+r.requester+(r.reviewer?" / Reviewed by "+r.reviewer:"")+(r.decision?" / "+r.decision:""),r.status,
      reviewable(r)?action("review",description(r),r.id):r.orderId&&<Button onClick={()=>navigate(url("View Purchase Order",r.orderId))}>{r.orderNumber}</Button>)))}
    {section==="rfqs"&&<>
      <Alert severity="info">Select approved requests to create a supplier invitation list. RFQs are recorded internally. No email is sent.</Alert>
      {group("Ready for quotation",d.requests.map(r=>r.status==="Approved"&&row(r.id,description(r),r.purpose,r.required,action("rfq",description(r),r.id))))}
      {group("Issued RFQs",d.requests.map(r=>r.rfq&&row(r.id,r.rfq+" / "+description(r),d.quotes.filter(q=>q.request===r.id).map(q=>q.name).join(", "),r.orderNumber||"Open")))}
    </>}
    {(["quotations","comparison"].includes(section)||report)&&<>
      {!d.requests.some(r=>r.rfq)&&<Alert severity="info">Create an RFQ from an approved requisition to collect supplier quotations.</Alert>}
      {d.requests.filter(r=>r.rfq).map(r=>group(r.rfq+" / "+description(r)+" / Required "+r.required,
        d.quotes.filter(q=>q.request===r.id).sort((x,y)=>Number(x.total??Infinity)-Number(y.total??Infinity)).map(q=>
          row(q.id,q.name+(q.reference?" / "+q.reference:""),q.total?"Rate "+q.rate+" / Tax "+q.tax+"% / Delivery "+q.delivery+
            (q.late?" (after required date)":"")+" / "+premium(q)+(q.selected&&r.awardReason?" / Award reason: "+r.awardReason:""):
            r.orderId?"Closed without an offer":"Awaiting quotation",
            (q.selected?"Selected / ":"")+(q.total?money(q.total,d.currency):r.orderId?"Closed":"Pending"),
            !r.orderId&&(section==="quotations"&&!q.total?action("quote",r.rfq+" / "+q.name,q.id):
              section==="comparison"&&q.total?action("award",description(r)+" / "+q.name+" / "+money(q.total,d.currency),q.id,{offer:q}):null)))))}
    </>}
    {(section==="goods-receipts"||report)&&<>
      <Alert severity="info">General stock receipts cover unallocated quantities in company currency. Receive project allocations in Project Procurement.</Alert>
      {group("Open order lines",lines.map(l=>row(l.id,l.number+" / "+l.name,l.vendor+" / Ordered "+l.quantity+" "+l.unit+
        (l.expected?" / Expected "+l.expected+(late(l)?" (overdue)":""):""),l.available+" "+l.unit+" open",
        l.currency===d.currency?action("receive",l.number+" / "+l.name,l.id,{maximum:l.available,warehouse:l.warehouse||d.warehouses[0]?.id,fixed:!!l.warehouse}):null)))}
    </>}
    {(["goods-receipts","returns","invoices"].includes(section)||report)&&group("General goods receipts",d.receipts.map(r=>{
      const caption=r.grn+" / "+r.name+" / "+r.vendor;
      return row(r.line,caption,r.number+" / "+r.date+" / "+r.location+" / Received "+r.received+" "+r.unit,
        r.invoiced?"Invoiced":r.net+" "+r.unit+" net",
        !r.invoiced&&+r.net>0&&(section==="returns"?action("return",caption,r.line,{maximum:r.net}):
        section==="invoices"?action("invoice",caption+" / "+money(r.amount,r.currency),r.line,{amount:r.amount}):null));
    }))}
    {(section==="returns"||report)&&group("Posted returns",d.returns.map(r=>row(r.number,r.number+" / "+r.grn,r.reason+" / "+r.date,r.quantity+" returned")))}
    {financial&&(["payments","invoices"].includes(section)||report)&&group("Supplier invoices",invoices.map(i=>row(i.id,i.name+" / "+i.reference,
      i.orderNumber+" / "+i.grn+" / Due "+i.due+" / Invoiced "+money(i.amount,i.currency)+" / Paid "+money(i.paid,i.currency),
      +i.balance?money(i.balance,i.currency)+" / "+i.bucket:"Paid",
      section==="payments"&&+i.balance>0&&action("pay",i.name+" / "+i.reference,i.id,{maximum:i.balance}))))}
    {can("pay")&&(section==="payments"||report)&&group("Recorded payments",d.payments.map(p=>row(p.reference,p.reference+" / "+p.invoice,p.name+" / "+p.date,money(p.amount,p.currency))))}

    <Dialog open={!!draft} fullWidth maxWidth="sm" onClose={()=>!busy&&edit(undefined)}>
      {draft&&a&&<Box component="form" onSubmit={post}>
        <DialogTitle>{labels[a]}</DialogTitle>
        <DialogContent><Stack gap={2} pt={1}>
          <Typography fontWeight={600}>{draft.caption}</Typography>
          {error&&<Alert severity="error">{error}</Alert>}
          {a==="request"&&select("item","Item",d.items.map(i=>({...i,name:i.itemCode+" / "+i.name+" ("+i.unit.code+")"})))}
          {a==="review"&&select("decision","Decision",["Approved","Rejected"].map(id=>({id,name:id})))}
          {a==="rfq"&&<>
            <Typography>Select suppliers</Typography>
            {d.suppliers.map(s=><FormControlLabel key={s.id} label={s.name} control={<Checkbox checked={draft.suppliers.includes(s.id)} onChange={e=>edit({...draft,suppliers:e.target.checked?[...draft.suppliers,s.id]:draft.suppliers.filter(id=>id!==s.id)})}/>}/>)}
          </>}
          {a==="award"&&draft.offer&&<>
            <Alert severity={draft.offer.late||Number(draft.offer.premium)>0||draft.offer.pending?"warning":"info"}>
              {premium(draft.offer)}. Delivery {draft.offer.delivery}{draft.offer.late?" is after the required date":""}.
              {draft.offer.pending>0&&" Still awaiting "+draft.offer.pending+" supplier response(s)."}
              {" "}This closes the RFQ and creates one draft purchase order.
            </Alert>
            <TextField label="Reason for selection (optional)" name="reason" multiline minRows={2}
              helperText="Visible in the quotation comparison and purchase report." inputProps={{maxLength:500}}/>
          </>}
          {a==="receive"&&select("warehouse","Receiving warehouse",d.warehouses.filter(w=>!draft.fixed||w.id===draft.warehouse),draft.warehouse)}
          {tracking&&a==="receive"&&<>
            <TextField name="lot" label="Lot or batch" inputProps={{maxLength:64}}/>
            <TextField type="date" name="expiry" label="Lot expiry" InputLabelProps={{shrink:true}}/>
            <TextField name="serial" label="Serial number" helperText="Enter one serial for a quantity of one." inputProps={{maxLength:80}}/>
          </>}
          {a==="return"&&<Alert severity="warning">Stock will decrease and this quantity will reopen for replacement on the order.</Alert>}
          {["request","receive","return"].includes(a)&&amountField("quantity","Quantity","0.001",draft.maximum,draft.maximum)}
          {["invoice","quote","pay"].includes(a)&&<TextField name="reference" required label={a==="pay"?"Payment reference":a==="quote"?"Supplier quotation number":"Supplier invoice number"} inputProps={{maxLength:60}}/>}
          {a==="quote"&&<>{amountField("rate","Unit rate ("+d.currency+")","0.0001")}{amountField("tax","Tax %","0.001","100","0")}</>}
          {a==="pay"&&<Alert severity="info">Record a payment already made. This action does not transfer money.</Alert>}
          {["invoice","pay"].includes(a)&&amountField("amount","Amount ("+d.currency+")","0.01",draft.maximum,draft.amount||draft.maximum)}
          {["request","quote","invoice"].includes(a)&&<TextField type="date" required name="date" defaultValue={d.today} label={a==="request"?"Required by":a==="quote"?"Delivery date":"Due date"} InputLabelProps={{shrink:true}}/>}
          {["request","review","return"].includes(a)&&<TextField required name="reason" label={a==="request"?"Purpose":"Reason"} multiline minRows={2} inputProps={{maxLength:500}}/>}
        </Stack></DialogContent>
        <DialogActions><Button disabled={busy} onClick={()=>edit(undefined)}>Cancel</Button>
          <Button variant="contained" type="submit" disabled={busy||a==="rfq"&&!draft.suppliers.length}>Confirm</Button>
        </DialogActions>
      </Box>}
    </Dialog>
  </Stack>
}
