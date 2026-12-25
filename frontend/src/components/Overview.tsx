import {useEffect,useState} from "react";
import {Alert,Box,Button,Card,Chip,Divider,LinearProgress,Stack,Typography} from "@mui/material";
import Refresh from "@mui/icons-material/Refresh";
import {useNavigate} from "react-router-dom";
import {visible,url,quickActions,type ModuleKey,type Access} from "../navigation/registry";

type Count={label:string;value:number};
type Summary={
  attention?:{label:string;count:number;screen?:string}[];note?:string;trend?:Count[];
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

export function Overview({moduleKey,session}:{moduleKey:ModuleKey;session:Access}){
  const navigate=useNavigate();
  const [revision,refresh]=useState(0);
  const [data,set]=useState<Summary>(),[error,fail]=useState("");
  const po=moduleKey==="procurement",sales=moduleKey==="sales";
  const order=po?"Purchase Order":"Sales Order";
  const allowed=visible(session).flatMap(g=>g.children);
  const links=(quickActions[moduleKey]??[]).flatMap(key=>allowed.filter(s=>s.key===key));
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
  const trendPeak=Math.max(1,...(data?.trend?.map(m=>m.value)??[]));
  return <Stack spacing={2}>
    <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
      {(po||sales)&&session.permissions.includes((po?"Purchase":"Sales")+":create")&&
        <Button variant="contained" onClick={()=>navigate(url("New "+order))}>Create {order}</Button>}
      {links.map(s=><Button key={s.key} variant="outlined" onClick={()=>navigate(s.path)}>{s.label}</Button>)}
      <Button sx={{ml:"auto"}} disabled={!error&&!data} startIcon={<Refresh/>} onClick={()=>refresh(v=>v+1)}>Refresh</Button>
    </Stack>
    {error?<Alert severity="error">{error}</Alert>:!data?<LinearProgress/>:<>
      {data.note&&<Alert severity="info">{data.note}</Alert>}
      {!!data.attention?.length&&<Card variant="outlined" sx={{px:2,py:1.25,borderLeft:"4px solid",borderLeftColor:"warning.main"}}>
        <Stack direction="row" gap={1.25} alignItems="center" flexWrap="wrap">
          <Typography variant="subtitle2" fontWeight={700}>Needs attention</Typography>
          {data.attention.map(a=>{
            const target=allowed.find(s=>s.key===a.screen);
            return <Chip key={a.label} label={a.label+" ("+count(a.count)+")"} size="small"
              onClick={target?()=>navigate(target.path):undefined}
              sx={{height:"auto",maxWidth:"100%",bgcolor:"#fff4df",color:"#784508","& .MuiChip-label":{whiteSpace:"normal",py:.6}}}/>;
          })}
        </Stack>
      </Card>}
      <Box sx={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(176px,100%),1fr))",gap:1.5}}>
        {[...data.metrics.map(m=>({label:m.label,text:count(m.value),warning:m.value>0&&/Past |Low stock|Out of stock/.test(m.label)})),
          ...(data.amounts||[]).map(a=>({label:a.label+" / "+a.currency,text:money(a.amount,a.currency),warning:false}))].map(m=>
          <Card key={m.label} variant="outlined" sx={{px:2,py:1.5,borderTop:"3px solid",borderTopColor:m.warning?"warning.main":"#007c7a"}}>
            <Typography variant="body2" color="text.secondary">{m.label}</Typography>
            <Typography fontSize={24} fontWeight={750} sx={{overflowWrap:"anywhere",fontVariantNumeric:"tabular-nums"}}>{m.text}</Typography>
          </Card>)}
      </Box>
      <Box sx={{display:"grid",gridTemplateColumns:{xs:"minmax(0,1fr)",md:"minmax(270px,1fr) minmax(0,2fr)"},gap:2,alignItems:"start"}}>
        <Card variant="outlined" sx={{p:2}}>
          {data.trend&&<>
            <Typography variant="h6">{po?"Purchase":"Sales"} order volume</Typography>
            <Typography variant="caption" color="text.secondary">Orders excluding drafts and cancellations</Typography>
            <Box sx={{display:"grid",gridTemplateColumns:"repeat(6,minmax(0,1fr))",gap:.5,my:2}}>
              {data.trend.map((m,i)=><Stack key={m.label} alignItems="center" justifyContent="flex-end" gap={.5}>
                <Typography fontSize={12} fontWeight={700}>{count(m.value)}</Typography>
                <Box sx={{width:"62%",height:92*m.value/trendPeak,borderRadius:"3px 3px 0 0",bgcolor:i===5?"#007c7a":"#89b7cf"}}/>
                <Typography fontSize={11} color="text.secondary" textAlign="center">{m.label}</Typography>
              </Stack>)}
            </Box>
            <Divider sx={{mb:2}}/>
          </>}
          <Typography variant="h6">{data.chart}</Typography>
          {!data.bars.length&&<Typography color="text.secondary" mt={2}>No records to chart.</Typography>}
          {data.bars.map(b=><Box key={b.label} mt={2}>
            <Stack direction="row" justifyContent="space-between" gap={1}>
              <Typography variant="body2" sx={{overflowWrap:"anywhere"}}>{readable(b.label)}</Typography><strong>{count(b.value)}</strong>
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
              <Stack alignItems="flex-end" gap={.5} sx={{maxWidth:"100%",overflowWrap:"anywhere"}}>
                {r.amount&&r.currency&&<Typography fontWeight={600}>{money(r.amount,r.currency)}</Typography>}
                <Chip label={readable(r.status)} size="small" variant="outlined"/>
              </Stack>
            </Stack>)}
          </Stack>
        </Card>
      </Box>
      <Typography variant="caption" color="text.secondary">Business date {date(data.today,"UTC")} ({data.zone}). {po||sales?"Month-to-date values exclude drafts and cancellations. Order values are not payments.":moduleKey==="finance"?"Reversals reduce the original expense. Supplier payments are shown separately from expenses.":moduleKey==="inventory"?"Stock value uses current standard costs. Low stock counts positive balances at or below minimum.":"Production quantities are planned. Material and loss alerts count distinct orders."}</Typography>
    </>}
  </Stack>
}
