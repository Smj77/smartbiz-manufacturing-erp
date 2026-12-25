import {useEffect,useState} from "react";
import {Alert,Box,Button,Card,Chip,Dialog,DialogActions,DialogContent,DialogTitle,Divider,LinearProgress,Stack,Switch,TextField,Typography} from "@mui/material";

type Item={key:string;name:string;description:string;kind:"core"|"planned"|"optional";configured:boolean;blockedBy:string[];requiredBy:string[];notice?:string;enabled:boolean;entitled:boolean;dependencies:string[];version:number;archive:boolean};
type Catalog={items:Item[];history:{id:string;version?:number;reason?:string;entityId:string;action:string;createdAt:string;actor:{fullName:string}|null}[]};
type RecordSummary={code?:string;poNumber?:string;orderNumber?:string;status:string;createdAt:string};
async function request(path="",body?:object){
  const response=await fetch("/api/modules"+path,body?{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{});
  const value=await response.json();
  if(!response.ok)throw Error(value.error||"Configuration unavailable.");
  return value;
}
export function ModuleConfiguration({editable}:{editable:boolean}){
  const [data,set]=useState<Catalog>(),[pending,confirm]=useState<Item>(),[busy,wait]=useState(false);
  const [archive,view]=useState<{name:string;rows:RecordSummary[]}>();
  const [reason,setReason]=useState(""),[filter,setFilter]=useState("");
  const [error,fail]=useState("");
  const load=()=>request().then(set).catch(e=>fail(e.message));
  useEffect(()=>{void load()},[]);
  async function save(item:Item){
    wait(true);fail("");
    try{
      await request("/"+item.key,{enabled:!item.configured,version:item.version,reason:reason.trim()});
      try{if(typeof BroadcastChannel!=="undefined"){
        const channel=new BroadcastChannel("smartbiz-access");
        channel.postMessage("refresh");channel.close();
      }}catch{/* Other tabs also refresh on focus and periodically. */}
      window.location.reload();
    }catch(e){fail((e as Error).message);confirm(undefined);await load();wait(false)}
  }
  async function history(item:Item){
    wait(true);fail("");
    try{view({name:item.name,rows:await request("/"+item.key+"/history")})}
    catch(e){fail((e as Error).message)}
    finally{wait(false)}
  }
  const name=(key:string)=>data?.items.find(i=>i.key===key)?.name||key;
  const events=data?.history.filter(h=>!filter||h.entityId===filter)??[];
  const optional=data?.items.filter(i=>i.kind==="optional")??[];
  return <Stack gap={2}>
    <Box>
      <Typography variant="body2" color="text.secondary">Changes affect everyone in this company. Each user's permissions still apply.</Typography>
    </Box>
    {!editable&&<Alert severity="info">You have read-only access. Changing modules requires Settings edit permission.</Alert>}
    {error&&<Alert severity="error" action={<Button onClick={()=>{fail("");void load()}}>Refresh</Button>}>{error}</Alert>}
    {(!data&&!error||busy)&&<LinearProgress/>}
    {data&&<>
      <Stack direction="row" alignItems="center" gap={1}>
        <Typography variant="h6">Business modules</Typography>
        <Chip size="small" label={optional.filter(i=>i.enabled).length+" of "+optional.length+" active"}/>
      </Stack>
      <Box sx={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(310px,100%),1fr))",gap:1.5}}>
        {optional.map(item=>{
          const active=item.entitled;
          const blockers=item.configured?item.requiredBy:item.blockedBy;
          const label=!active?"Restricted":item.enabled?"Enabled":item.configured?"Blocked":"Disabled";
          return <Card key={item.key} variant="outlined" sx={{p:2}}>
            <Stack direction="row" alignItems="center" gap={1}>
              <Typography fontWeight={700} flex={1}>{item.name}</Typography>
              <Chip size="small" label={label} color={active&&item.enabled?"success":"default"}/>
              {active&&<Switch checked={item.configured} disabled={!editable||busy||!!blockers.length} inputProps={{"aria-label":item.name}} onChange={()=>{setReason("");confirm(item)}}/>}
            </Stack>
            <Typography variant="body2" color="text.secondary" my={1}>{item.description}</Typography>
            {!!item.dependencies.length&&<Typography variant="caption" display="block">Requires {item.dependencies.map(name).join(", ")}</Typography>}
            {!active&&<Typography variant="body2" color="text.secondary">Unavailable under this company's platform entitlement.</Typography>}
            {active&&!!item.requiredBy.length&&<Typography variant="body2">Disable {item.requiredBy.map(name).join(", ")} first.</Typography>}
            {active&&!!item.blockedBy.length&&<Typography variant="body2" color="warning.dark">
              {item.configured?"Configured but inactive. ":""}Requires active {item.blockedBy.map(name).join(", ")}.
            </Typography>}
            {item.notice&&<Alert severity="warning" sx={{mt:1}}>{item.notice}</Alert>}
            {item.archive&&<Button disabled={busy} onClick={()=>history(item)}>View historical records</Button>}
          </Card>
        })}
      </Box>
      <Card variant="outlined" sx={{p:2}}>
        <Typography variant="h6">Protected modules</Typography>
        <Typography variant="body2" color="text.secondary" mb={1}>Core services stay enabled. Access still depends on each user's role.</Typography>
        <Stack direction="row" flexWrap="wrap" gap={1}>
          {data.items.filter(i=>i.kind==="core").map(i=><Chip key={i.key} label={i.name} size="small"/>)}
        </Stack>
      </Card>
      <Card variant="outlined" sx={{p:2}}>
        <Typography variant="h6">Development roadmap</Typography>
        {data.items.filter(i=>i.kind==="planned").map(i=><Box key={i.key} mt={1}>
          <Chip size="small" label="Planned" sx={{mr:1}}/>{i.name}
          <Typography variant="body2" color="text.secondary">{i.description}</Typography>
        </Box>)}
      </Card>
      <Card variant="outlined" sx={{p:2}}>
        <Stack direction={{xs:"column",sm:"row"}} gap={1} justifyContent="space-between">
          <Box><Typography variant="h6">Activation history</Typography>
          <Typography variant="caption">Latest 50 changes across this company</Typography></Box>
          <TextField select size="small" label="Filter history" SelectProps={{native:true}} InputLabelProps={{shrink:true}}
            value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="">All modules</option>
            {optional.map(i=><option key={i.key} value={i.key}>{i.name}</option>)}
          </TextField>
        </Stack>
        {!events.length&&<Typography color="text.secondary">No changes recorded.</Typography>}
        {events.map(h=><Box key={h.id} py={1}>
          {name(h.entityId)} {h.action==="module.enabled"?"enabled":"disabled"} by {h.actor?.fullName||"System"}
          <Typography variant="body2" color="text.secondary">{new Date(h.createdAt).toLocaleString("en-IN")}{h.version?" | Version "+h.version:""}</Typography>
          {h.reason&&<Typography variant="body2" sx={{overflowWrap:"anywhere"}}>{h.reason}</Typography>}
          <Divider/>
        </Box>)}
      </Card>
    </>}
    <Dialog open={!!pending} onClose={()=>!busy&&confirm(undefined)}>
      <DialogTitle>{pending?.configured?"Disable":"Enable"} {pending?.name}?</DialogTitle>
      <DialogContent>
        <Typography>{pending?.configured?"Operational access will stop. Records will be retained.":"Users with the required permissions will regain access."}</Typography>
        {pending?.configured&&<Alert severity="info" sx={{mt:1}}>{
          pending.key==="inventory"?"Authorized purchasing and project workflows can still post to the shared stock ledger.":
          pending.key==="finance"?"Authorized project expense processing remains available.":
          ["projects","procurement"].includes(pending.key)?"Project procurement will also be unavailable.":
          "Related screens, reports and shortcuts will be hidden."
        }</Alert>}
        <TextField fullWidth multiline rows={2} sx={{mt:2}} label="Reason for change (optional)" value={reason}
          inputProps={{maxLength:250}} disabled={busy} onChange={e=>setReason(e.target.value)}
          helperText="Visible to company administrators in activation history."/>
      </DialogContent>
      <DialogActions><Button disabled={busy} onClick={()=>confirm(undefined)}>Cancel</Button>
        <Button variant="contained" disabled={busy} onClick={()=>pending&&save(pending)}>Confirm change</Button></DialogActions>
    </Dialog>
    <Dialog open={!!archive} onClose={()=>view(undefined)} fullWidth>
      <DialogTitle>{archive?.name} history</DialogTitle>
      <DialogContent><Typography variant="body2">Read-only access to the latest 100 authorized records</Typography>
        {archive?.rows.map(r=><Box sx={{overflowWrap:"anywhere"}} py={1} key={r.code||r.poNumber||r.orderNumber}>{r.code||r.poNumber||r.orderNumber} &middot; {r.status} &middot; {new Date(r.createdAt).toLocaleDateString("en-IN")}</Box>)}
        {!archive?.rows.length&&<Typography>No records found.</Typography>}
      </DialogContent>
      <DialogActions><Button onClick={()=>view(undefined)}>Close</Button></DialogActions>
    </Dialog>
  </Stack>
}
