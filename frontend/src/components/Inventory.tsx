import {useEffect,useState,type FormEvent,type ReactNode} from "react";
import {Alert,Box,Button,Card,Chip,Dialog,DialogActions,DialogContent,DialogTitle,Divider,LinearProgress,MenuItem,Stack,TextField,Typography} from "@mui/material";
import Refresh from "@mui/icons-material/Refresh";
import {useNavigate} from "react-router-dom";
import {visible,type Access} from "../navigation/registry";

type Trace={lot:string;serial:string;expiry:string|null};
type Located=Trace & {item:string;warehouse:string;code:string;name:string;location:string;unit:string};
type Position=Located & {onHand:string;held:string;project:string;available:string;value:string|null;cost:string};
type Movement=Located & {id:string;date:string;type:string;source:string;grn?:string;reference:string;quantity:string;cost:string;reason:string};
type Operation=Located & {id:string;action:string;date:string;actor:string;reason:string;destination?:string;parent:string;
  quantity:string;remaining:string;previous:string;decision:string|null;previousCost:string;cost:string};
type Item={id:string;name:string;itemCode:string;standardCost:string;minimumStock:string;unit:{code:string;decimalPlaces:number}};
type Data={
  items:Item[];warehouses:{id:string;name:string}[];positions:Position[];ledger:Movement[];history:Operation[];
  reorder:{item:string;code:string;name:string;minimum:string;unit:string;available:string;shortfall:string}[];
  currency:string;today:string;valuation:string;missing:number;drift:number;me:string
};
const labels={receipt:"Receive material",issue:"Issue material",transfer:"Transfer stock",count:"Submit count",adjust:"Request adjustment",
  reserve:"Reserve stock",release:"Release reservation",approve:"Approve",reject:"Reject",cost:"Set standard cost"};
type Action=keyof typeof labels;
type Draft={action:Action;key:string;position?:Position;source?:Operation;item?:Item};
const qty=(value:string|number)=>Number(value).toLocaleString("en-IN",{maximumFractionDigits:3});
const date=(v:string)=>new Date(v).toLocaleString("en-IN",{day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit"});
const trace=(r:Trace)=>[r.lot&&"Lot "+r.lot,r.serial&&"Serial "+r.serial,r.expiry&&"Expires "+r.expiry].filter(Boolean).join(" / ");
const itemTitle=(r:Located)=>r.code+" / "+r.name;
const typeLabel=(v:string)=>v.replace(/_/g," ");
const options:Record<string,Action>={issues:"issue",transfers:"transfer",adjustments:"adjust",counts:"count",reservations:"reserve"};
const movementTypes:Record<string,string[]>={receipts:["MATERIAL_RECEIPT","PURCHASE_RECEIPT","PRODUCTION_OUTPUT","PROJECT_RETURN","SALES_RETURN"],
  issues:["MATERIAL_ISSUE","PROJECT_ISSUE","PRODUCTION_ISSUE","SALES_DISPATCH"],transfers:["TRANSFER_IN","TRANSFER_OUT"]};

function PostDialog({draft,data,close,saved}:{draft:Draft;data:Data;close:()=>void;saved:(text:string)=>void}){
  const {action:a,position:p,source:s,item}=draft;
  const [busy,wait]=useState(false),[error,fail]=useState("");
  const [itemId,choose]=useState(item?.id||p?.item||s?.item||"");
  const [warehouse,select]=useState(p?.warehouse||s?.warehouse||data.warehouses[0]?.id||"");
  const selected=data.items.find(i=>i.id===itemId);
  const step=10**(-Math.min(3,selected?.unit.decimalPlaces??3));
  const review=a==="approve"||a==="reject",newLocation=!p&&!s&&a!=="cost";
  const max=s?.remaining||p?.available;
  const source=p||s;
  async function post(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return;
    const values=Object.fromEntries(new FormData(e.currentTarget));
    const tracking=source?{lot:source.lot,serial:source.serial,expiry:source.expiry}:{lot:values.lot||"",serial:values.serial||"",expiry:values.expiry||null};
    const body={...values,tracking,action:a,item:itemId,warehouse,parent:s?.id,key:draft.key,
      previous:item?.standardCost,expected:p?.onHand||"0"};
    wait(true);fail("");
    try{
      const r=await fetch("/api/inventory",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const result=await r.json();
      if(!r.ok)throw Error(result.error);
      saved(a==="count"||a==="adjust"?"Submitted for independent review. Stock has not changed.":"Recorded successfully.");
    }catch(e){fail((e as Error).message);wait(false)}
  }
  return <Dialog open fullWidth maxWidth="sm" onClose={()=>!busy&&close()}>
    <Box component="form" onSubmit={post}>
      <DialogTitle>{labels[a]}</DialogTitle>
      <DialogContent><Stack gap={2} mt={1}>
        {error&&<Alert severity="error">{error}</Alert>}
        {source&&<Box>
          <Typography fontWeight={700}>{itemTitle(source)}</Typography>
          <Typography variant="body2">{source.location} / {source.unit} {trace(source)}</Typography>
          {p&&<Typography variant="body2">On hand {qty(p.onHand)} / Available {qty(p.available)}</Typography>}
          {s&&<Typography>{s.reason}</Typography>}
        </Box>}
        {item&&<Typography>{item.itemCode} / {item.name}</Typography>}
        {newLocation&&<>
          <TextField required select label="Item" value={itemId} onChange={e=>choose(e.target.value)}>
            {data.items.map(i=><MenuItem key={i.id} value={i.id}>{i.itemCode} / {i.name} ({i.unit.code})</MenuItem>)}
          </TextField>
          <TextField required select label="Warehouse" value={warehouse} onChange={e=>select(e.target.value)}>
            {data.warehouses.map(w=><MenuItem key={w.id} value={w.id}>{w.name}</MenuItem>)}
          </TextField>
          {a==="receipt"?<Alert severity="info">Use Goods Receipts for purchase orders. This receipt adds unallocated stock.</Alert>:
            <Alert severity="info">Use this form for an empty position. Select an existing stock row to change its quantity.</Alert>}
          <TextField name="lot" label="Lot or batch" inputProps={{maxLength:64}}/>
          <TextField name="expiry" type="date" label="Lot expiry" InputLabelProps={{shrink:true}}/>
          <TextField name="serial" label="Serial number" helperText="Use one piece per serial number." inputProps={{maxLength:80}}/>
        </>}
        {a==="transfer"&&<TextField select required label="Destination warehouse" name="destination" defaultValue="">
          {data.warehouses.filter(w=>w.id!==warehouse).map(w=><MenuItem key={w.id} value={w.id}>{w.name}</MenuItem>)}
        </TextField>}
        {a==="adjust"&&<TextField required select name="direction" label="Direction" defaultValue="increase">
          <MenuItem value="increase">Increase</MenuItem>{p&&<MenuItem value="decrease">Decrease</MenuItem>}
        </TextField>}
        {review&&s&&<Alert severity={a==="approve"?"warning":"info"}>
          {s.action==="count"?"Physical count":"Signed adjustment"} {qty(s.quantity)} / Recorded balance {qty(s.previous)}.
          {a==="approve"?" Approval posts any difference immediately.":" Rejection leaves stock unchanged."}
        </Alert>}
        {!review&&a!=="cost"&&<TextField required name="quantity" label={a==="count"?"Counted quantity":"Quantity"} type="number"
          helperText={s?"Remaining reservation "+qty(s.remaining):undefined}
          inputProps={{step,min:a==="count"?0:step,max:["adjust","count","receipt"].includes(a)?undefined:max}}/>}
        {(a==="receipt"||a==="cost")&&<TextField key={itemId} name="cost" required type="number" label={(a==="cost"?"Standard cost":"Receipt unit cost")+" ("+data.currency+")"}
          defaultValue={selected?.standardCost||""} inputProps={{min:a==="cost"?0.0001:0,step:"0.0001"}}/>}
        <TextField name="reason" required label="Reason or reference" inputProps={{maxLength:300}} multiline minRows={2}/>
      </Stack></DialogContent>
      <DialogActions><Button disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" variant="contained" disabled={busy}>Confirm</Button></DialogActions>
    </Box>
  </Dialog>
}

function genealogy(rows:Movement[],code:string,forward:boolean){
  const key=(r:Movement)=>JSON.stringify([r.item,r.lot,r.serial]);
  const tracked=(r:Movement)=>!!(r.lot||r.serial);
  const found=new Set(rows.filter(r=>tracked(r)&&(r.lot===code||r.serial===code)).map(key));
  const batches=new Set<string>();
  let size=-1;
  while(size!==found.size){
    size=found.size;
    for(const r of rows) if(r.type===(forward?"PRODUCTION_ISSUE":"PRODUCTION_OUTPUT")&&found.has(key(r))) batches.add(r.reference);
    for(const r of rows) if(r.type===(forward?"PRODUCTION_OUTPUT":"PRODUCTION_ISSUE")&&batches.has(r.reference)&&tracked(r))found.add(key(r));
  }
  return rows.filter(r=>found.has(key(r))||(r.source==="PRODUCTION"&&batches.has(r.reference)));
}
export function Inventory({section,session}:{section:string;session:Access}){
  const [barcode,scan]=useState(""),[direction,setDirection]=useState("forward");
  const [scanError,setScanError]=useState("");
  async function capture(file:File){
    setScanError("");
    try{
      const Detector=(window as unknown as {BarcodeDetector?:new()=>{detect:(image:ImageBitmap)=>Promise<{rawValue:string}[]>}}).BarcodeDetector;
      if(!Detector)throw Error("Photo scanning is unavailable in this browser. Use a keyboard scanner or enter the code.");
      if(file.size>12000000)throw Error("Choose a photo smaller than 12 MB.");
      const image=await createImageBitmap(file);
      try{
        const codes=await new Detector().detect(image);
        if(codes.length!==1)throw Error("Photograph one clear barcode at a time.");
        scan(codes[0].rawValue);
      }finally{image.close()}
    }catch(e){setScanError((e as Error).message)}
  }
  const [data,set]=useState<Data>(),[tick,refresh]=useState(0),[query,search]=useState(""),[warehouse,filter]=useState("");
  const [draft,open]=useState<Draft>(),[error,fail]=useState(""),[message,notice]=useState("");
  const navigate=useNavigate();
  const can=(action:string)=>session.permissions.includes("Inventory:"+action);
  const screens=visible(session).flatMap(g=>g.children);
  const report=section==="inventory-reports";
  useEffect(()=>{
    const controller=new AbortController();
    set(undefined);fail("");
    fetch("/api/inventory",{signal:controller.signal}).then(async r=>{
      const body=await r.json();if(!r.ok)throw Error(body.error);
      if(!controller.signal.aborted)set(body);
    }).catch(e=>{if(!controller.signal.aborted)fail(e.message)});
    return ()=>controller.abort();
  },[tick]);
  if(!data)return error?<Alert severity="error" action={<Button onClick={()=>refresh(t=>t+1)}>Retry</Button>}>{error}</Alert>:<LinearProgress/>;
  const d=data;
  const money=(v:string)=>d.currency+" "+Number(v).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:4});
  const matches=(...fields:(string|null|undefined)[])=>fields.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const show=(r:Located)=>!warehouse||r.warehouse===warehouse;
  function action(a:Action,props:Partial<Draft>={},text=labels[a]){
    if(report||!can(a==="cost"?"edit":a==="approve"||a==="reject"?"approve":"create"))return null;
    return <Button size="small" variant={a==="receipt"||a==="approve"?"contained":"outlined"}
      onClick={()=>{notice("");open({...props,action:a,key:crypto.randomUUID()})}}>{text}</Button>;
  }
  function row(key:string,title:string,details:string,badge:string,buttons?:ReactNode,warning=false){
    if(!matches(title,details,badge))return null;
    return <Stack key={key} direction="row" alignItems="center" gap={1.25} flexWrap="wrap" sx={{p:1.75,breakInside:"avoid"}}>
      <Box sx={{flex:"1 1 250px",overflowWrap:"anywhere"}}>
        <Typography fontWeight={650}>{title}</Typography>
        <Typography variant="body2" color="text.secondary">{details}</Typography>
      </Box>
      <Chip label={badge} color={warning?"warning":"default"} size="small" variant="outlined"/>
      {buttons}
    </Stack>
  }
  function group(title:string,children:ReactNode[]){
    const found=children.filter(Boolean);
    return <Card variant="outlined">
      <Typography sx={{px:2,py:1.25,bgcolor:"action.hover"}} fontWeight={700}>{title} ({found.length})</Typography>
      {found.length?<Stack divider={<Divider/>}>{found}</Stack>:<Typography p={2} color="text.secondary">{query||warehouse?"No matching records.":"No records to display."}</Typography>}
    </Card>
  }
  const expired=(p:Trace)=>!!p.expiry&&p.expiry<d.today;
  const current=d.positions.filter(show).filter(p=>section==="lots"?p.lot:section==="serials"?p.serial:true);
  const mode=options[section];
  const history=d.history.filter(show);
  const code=barcode.trim().toUpperCase();
  const menu=section==="receipts"?["goods-receipts","ledger"]:section==="reorder"?["requisitions","items"]:
    ["stock-overview","ledger","receipts","issues","transfers","inventory-reports"];
  return <Stack gap={2} sx={{"@media print":{"& button,& .tools":{display:"none"},"& .MuiCard-root":{overflow:"visible"}}}}>
    {["ledger","lots","serials"].includes(section)&&<Card sx={{p:2}}>
      <Stack direction={{xs:"column",sm:"row"}} gap={1}>
        <TextField fullWidth label="Scan or enter lot or serial" value={barcode} onChange={e=>scan(e.target.value)}/>
        <Button component="label" variant="outlined">Scan photo<input hidden type="file" accept="image/*" capture="environment"
          onChange={e=>{const file=e.target.files?.[0];if(file)void capture(file);e.target.value=""}}/></Button>
        <TextField select label="Trace" SelectProps={{SelectDisplayProps:{"aria-label":"Trace direction"}}} sx={{minWidth:180}} value={direction} onChange={e=>setDirection(e.target.value)}>
          <MenuItem value="forward">Forward to sales</MenuItem><MenuItem value="reverse">Back to materials</MenuItem>
        </TextField>
      </Stack>
      {scanError&&<Alert severity="info">{scanError}</Alert>}
      {code&&group("Linked movements across warehouses",genealogy(d.ledger,code,direction==="forward").map(r=>
        <Box key={r.id} sx={{p:1,overflowWrap:"anywhere"}}><strong>{itemTitle(r)} · {trace(r)}</strong>
          <Typography variant="body2">{date(r.date)} · {r.location} · {typeLabel(r.type)} · {qty(r.quantity)} {r.unit} · {r.grn||r.reference}</Typography>
        </Box>))}
    </Card>}
    <Stack className="tools" direction="row" gap={1} flexWrap="wrap">
      {menu.map(k=>screens.find(s=>s.key===k)).map(s=>s&&s.key!==section?<Button key={s.key} size="small" variant="outlined" onClick={()=>navigate(s.path)}>{s.label}</Button>:null)}
    </Stack>
    <Stack className="tools" direction="row" flexWrap="wrap" gap={1} alignItems="center">
      <TextField size="small" label="Search inventory" value={query} onChange={e=>search(e.target.value)}/>
      {!["reorder","valuation"].includes(section)&&<TextField size="small" select label="Warehouse" sx={{minWidth:160}} value={warehouse} onChange={e=>filter(e.target.value)}>
        <MenuItem value="">All warehouses</MenuItem>{d.warehouses.map(w=><MenuItem key={w.id} value={w.id}>{w.name}</MenuItem>)}
      </TextField>}
      <Button size="small" startIcon={<Refresh/>} onClick={()=>{notice("");refresh(t=>t+1)}}>Refresh</Button>
      {section==="receipts"&&action("receipt")}
      {(mode==="count"||mode==="adjust")&&action(mode,{},"Empty position")}
      {report&&can("export")&&<><Button onClick={()=>window.print()}>Print / PDF</Button><Button href="/api/inventory/export" variant="contained">Excel (all records)</Button></>}
    </Stack>
    {message&&<Alert severity="success" onClose={()=>notice("")}>{message}</Alert>}
    {d.drift>0&&<Alert severity="error">{d.drift} warehouse balances differ from the ledger. Reconcile before posting.</Alert>}
    {(section==="valuation"||report)&&<Card variant="outlined" sx={{p:2,borderLeft:"4px solid",borderLeftColor:"primary.main"}}>
      <Typography variant="body2">Company stock at standard cost</Typography>
      <Typography variant="h5">{money(d.valuation)}</Typography>
      <Typography variant="body2">{d.missing} stock positions excluded because their standard cost is unset. Totals cover all warehouses.</Typography>
    </Card>}

    {["counts","adjustments"].includes(section)&&group("Review history",history.filter(r=>r.action===mode).map(r=>{
      const decision=d.history.find(h=>h.parent===r.id&&["approve","reject"].includes(h.action));
      return row(r.id,itemTitle(r)+" / "+r.location,
        [trace(r),date(r.date),r.reason,"Recorded "+qty(r.previous),mode==="count"?"Counted "+qty(r.quantity):"Change "+qty(r.quantity),decision?.reason].filter(Boolean).join(" / "),
        r.decision==="approve"?"Approved":r.decision==="reject"?"Rejected":"Pending",
        !r.decision&&r.actor!==d.me&&<>{action("approve",{source:r})}{action("reject",{source:r})}</>);
    }))}
    {["issues","reservations"].includes(section)&&group("Open reservations",history.filter(r=>r.action==="reserve"&&+r.remaining>0).map(r=>
      row(r.id,itemTitle(r)+" / "+r.location,[trace(r),r.reason,date(r.date)].filter(Boolean).join(" / "),qty(r.remaining)+" "+r.unit+" held",
        (r.actor===d.me||can("edit"))&&<>{!expired(r)&&action("issue",{source:r},"Issue reserved")}{action("release",{source:r})}</>)))}
    {(mode||["stock-overview","lots","serials","valuation"].includes(section)||report)&&group("Stock by warehouse",current.map((p,i)=>{
      const available=+p.available>0;
      const warn=expired(p);
      const usable=!warn&&available;
      const cost=section==="valuation"||report;
      const summary=[p.location,trace(p),qty(p.onHand)+" "+p.unit+" on hand",+p.held?qty(p.held)+" held":"",
        +p.project?qty(p.project)+" project reserved":"",cost?"Unit cost "+money(p.cost):"",warn?"Expired":""].filter(Boolean).join(" / ");
      const buttons=<>
        {mode&&(["count","adjust"].includes(mode)||available&&(mode==="transfer"||!warn))&&action(mode,{position:p})}
        {section==="stock-overview"&&<Button size="small" onClick={()=>{search(p.code);filter(p.warehouse)}}>Focus</Button>}
      </>;
      return row(String(i),itemTitle(p),summary,cost?p.value===null?"Cost unset":money(p.value):warn?"Expired":qty(p.available)+" "+p.unit+" free",buttons,warn||!usable&&+p.onHand<0);
    }))}
    {section==="valuation"&&group("Item standard costs",d.items.map(i=>row(i.id,i.itemCode+" / "+i.name,"Per "+i.unit.code,
      +i.standardCost?money(i.standardCost):"Unset",action("cost",{item:i}))))}
    {(section==="reorder"||report)&&group("Reorder watchlist",d.reorder.map(r=>row(r.item,r.code+" / "+r.name,
      "Usable "+qty(r.available)+" "+r.unit+" / Minimum "+qty(r.minimum)+" "+r.unit,
      +r.shortfall?"Short by "+qty(r.shortfall)+" "+r.unit:"At minimum",null,+r.shortfall>0)))}
    {(report||movementTypes[section]||["ledger","lots","serials"].includes(section))&&group("Movement history",d.ledger.filter(show)
      .filter(r=>section==="lots"?r.lot:section==="serials"?r.serial:!movementTypes[section]||movementTypes[section].includes(r.type))
      .map(r=>row(r.id,itemTitle(r)+" / "+typeLabel(r.type),[date(r.date),r.location,trace(r),r.grn||r.source,r.reason,r.reference].filter(Boolean).join(" / "),
        (+r.quantity>0?"+":"")+qty(r.quantity)+" "+r.unit)))}
    {section==="reservations"&&group("Reservation activity",history.filter(r=>r.action==="reserve"||r.action==="release"||r.action==="issue"&&r.parent)
      .map(r=>row(r.id,itemTitle(r)+" / "+r.location,[trace(r),date(r.date),r.reason].filter(Boolean).join(" / "),r.action+" "+qty(r.quantity)+" "+r.unit)))}
    {draft&&<PostDialog draft={draft} data={d} close={()=>open(undefined)} saved={text=>{notice(text);open(undefined);refresh(n=>n+1)}}/>}
  </Stack>
}
