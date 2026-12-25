import {useEffect,useState} from "react";
import {Alert,Box,Button,Card,Chip,Divider,LinearProgress,Stack,Typography} from "@mui/material";
import Refresh from "@mui/icons-material/Refresh";
import {useNavigate} from "react-router-dom";
import {visible,url,type Access} from "../navigation/registry";

type Count={label:string;value:number};
type Summary={
  today:string;zone:string;metrics:Count[];chart:string;bars:Count[];recent:string;
  amounts?:{currency:string;amount:string;label:string}[];
  rows:{id?:string;title:string;subtitle:string;date:string;status:string;amount?:string;currency?:string}[];
};
const count=(value:number)=>value.toLocaleString("en-IN");
function money(amount:string,currency:string){
  try{return Number(amount).toLocaleString("en-IN",{style:"currency",currency})}
  catch{return currency+" "+Number(amount).toLocaleString("en-IN")}
}
const readable=(s:string)=>s.replace(/_/g," ");
const date=(s:string,zone:string)=>new Date(s).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric",timeZone:zone});

export function Overview({moduleKey,session}:{moduleKey:string;session:Access}){
  const navigate=useNavigate();
  const [revision,refresh]=useState(0);
  const [data,set]=useState<Summary>(),[error,fail]=useState("");
  const po=moduleKey==="procurement",sales=moduleKey==="sales";
  const order=po?"Purchase Order":"Sales Order";
  const actions:Record<string,string[]>={
    procurement:["po","requisitions","goods-receipts","purchase-reports","project-purchases"],sales:["so","customers"],
    inventory:["stock-overview","ledger","receipts","issues","inventory-reports","items"],production:["inventory-overview","items"],
    finance:["costing","project-reports","planning-reports"]
  };
  const allowed=visible(session).flatMap(g=>g.children);
  const links=actions[moduleKey].flatMap(key=>allowed.filter(s=>s.key===key));
  useEffect(()=>{
    const controller=new AbortController();
    fail("");set(undefined);
    fetch("/api/overview/"+moduleKey,{signal:controller.signal})
      .then(async response=>{
        const result=await response.json();
        if(!response.ok)throw Error(result.error);
        if(!controller.signal.aborted)set(result);
      }).catch(e=>{if(!controller.signal.aborted)fail(e.message||"Unable to load dashboard.")});
    return ()=>controller.abort();
  },[moduleKey,revision]);
  const peak=Math.max(1,...(data?.bars.map(b=>b.value)||[]));
  return <Stack spacing={2}>
    <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
      {(po||sales)&&session.permissions.includes((po?"Purchase":"Sales")+":create")&&
        <Button variant="contained" onClick={()=>navigate(url("New "+order))}>Create {order}</Button>}
      {links.map(s=><Button key={s.key} variant="outlined" onClick={()=>navigate(s.path)}>{s.label}</Button>)}
      <Button sx={{ml:"auto"}} disabled={!error&&!data} startIcon={<Refresh/>} onClick={()=>refresh(v=>v+1)}>Refresh</Button>
    </Stack>
    {error?<Alert severity="error">{error}</Alert>:!data?<LinearProgress/>:<>
      <Box sx={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(174px,100%),1fr))",gap:1.5}}>
        {[...data.metrics.map(m=>({label:m.label,text:count(m.value),warning:m.value>0&&/Past |Low stock|Out of stock/.test(m.label)})),
          ...(data.amounts||[]).map(a=>({label:a.label+" / "+a.currency,text:money(a.amount,a.currency),warning:false}))].map(m=>
          <Card key={m.label} variant="outlined" sx={{p:2,borderTop:"3px solid",borderTopColor:m.warning?"warning.main":"primary.main"}}>
            <Typography variant="body2" color="text.secondary">{m.label}</Typography>
            <Typography fontSize={24} fontWeight={750} sx={{overflowWrap:"anywhere",fontVariantNumeric:"tabular-nums"}}>{m.text}</Typography>
          </Card>)}
      </Box>
      <Box sx={{display:"grid",gridTemplateColumns:{xs:"1fr",md:"minmax(240px,1fr) minmax(0,2fr)"},gap:2,alignItems:"start"}}>
        <Card variant="outlined" sx={{p:2}}>
          <Typography variant="h6">{data.chart}</Typography>
          {!data.bars.length&&<Typography color="text.secondary" mt={2}>No records to chart.</Typography>}
          {data.bars.map(b=><Box key={b.label} mt={2}>
            <Stack direction="row" justifyContent="space-between" gap={1}>
              <Typography variant="body2">{readable(b.label)}</Typography><strong>{count(b.value)}</strong>
            </Stack>
            <LinearProgress aria-label={readable(b.label)} variant="determinate" value={100*b.value/peak} sx={{height:8,borderRadius:1,mt:.75,bgcolor:"#e3efef"}}/>
          </Box>)}
        </Card>
        <Card variant="outlined" sx={{p:2}}>
          <Typography variant="h6" mb={1}>{data.recent}</Typography>
          {!data.rows.length&&<Typography color="text.secondary">No activity to show.</Typography>}
          <Stack divider={<Divider/>}>
            {data.rows.map((r,index)=><Stack key={index} direction="row" alignItems="center" gap={1} py={1.25} flexWrap="wrap">
              <Box flex="1 1 170px" sx={{overflowWrap:"anywhere"}}>
                {r.id?<Button sx={{p:0,minWidth:0}} onClick={()=>navigate(url("View "+order,r.id))}>{r.title}</Button>:<Typography fontWeight={600}>{r.title}</Typography>}
                <Typography variant="body2" color="text.secondary">{readable(r.subtitle)}</Typography>
                <Typography variant="caption" color="text.secondary">{date(r.date,po||sales||moduleKey==="finance"?"UTC":data.zone)}</Typography>
              </Box>
              <Stack alignItems="flex-end" gap={.5}>
                {r.amount&&r.currency&&<Typography fontWeight={600}>{money(r.amount,r.currency)}</Typography>}
                <Chip label={readable(r.status)} size="small" variant="outlined"/>
              </Stack>
            </Stack>)}
          </Stack>
        </Card>
      </Box>
      <Typography variant="caption" color="text.secondary">Business date {date(data.today,"UTC")} ({data.zone}). {po||sales?"Month-to-date totals exclude drafts and cancellations.":moduleKey==="finance"?"Operational expenses only. Reversals reduce the original expense.":moduleKey==="inventory"?"Low stock counts positive balances at or below the minimum.":"Production quantities are planned."}</Typography>
    </>}
  </Stack>
}
