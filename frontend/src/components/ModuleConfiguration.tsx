import {useEffect,useState} from "react";
import {Alert,Box,Button,Card,Chip,Dialog,DialogActions,DialogContent,DialogTitle,Divider,LinearProgress,Stack,Switch,Typography} from "@mui/material";

type Item={key:string;name:string;description:string;kind:"core"|"planned"|"optional";enabled:boolean;entitled:boolean;dependencies:string[];version:number;archive:boolean};
type Catalog={items:Item[];history:{entityId:string;action:string;createdAt:string;actor:{fullName:string}|null}[]};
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
  const [error,fail]=useState("");
  const load=()=>request().then(set).catch(e=>fail(e.message));
  useEffect(()=>{void load()},[]);
  async function save(item:Item){
    wait(true);fail("");
    try{
      await request("/"+item.key,{enabled:!item.enabled,version:item.version});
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
  return <Stack gap={2}>
    <Alert severity="info">Changes apply to everyone in this company. Project procurement requires both Procurement and Project Management. Disabling either removes access to that workflow.</Alert>
    {error&&<Alert severity="error" action={<Button onClick={()=>{fail("");void load()}}>Refresh</Button>}>{error}</Alert>}
    {(!data&&!error||busy)&&<LinearProgress/>}
    {data&&<>
      <Box sx={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(310px,100%),1fr))",gap:1.5}}>
        {data.items.map(item=>{
          const active=item.kind==="optional"&&item.entitled;
          const label=item.kind==="core"?"Required":item.kind==="planned"?"Planned":!item.entitled?"Restricted":item.enabled?"Enabled":"Disabled";
          return <Card key={item.key} variant="outlined" sx={{p:2}}>
            <Stack direction="row" alignItems="center" gap={1}>
              <Typography fontWeight={700} flex={1}>{item.name}</Typography>
              <Chip size="small" label={label} color={active&&item.enabled?"success":"default"}/>
              {active&&<Switch checked={item.enabled} disabled={!editable||busy} inputProps={{"aria-label":item.name}} onChange={()=>confirm(item)}/>}
            </Stack>
            <Typography variant="body2" color="text.secondary" my={1}>{item.description}</Typography>
            {!!item.dependencies.length&&<Typography variant="caption" display="block">Requires {item.dependencies.map(name).join(", ")}</Typography>}
            {item.archive&&<Button disabled={busy} onClick={()=>history(item)}>View historical records</Button>}
          </Card>
        })}
      </Box>
      <Card variant="outlined" sx={{p:2}}>
        <Typography variant="h6">Activation history</Typography>
        {!data.history.length&&<Typography color="text.secondary">No changes recorded.</Typography>}
        {data.history.map((h,index)=><Box key={index} py={1}>
          {name(h.entityId)} {h.action==="module.enabled"?"enabled":"disabled"} by {h.actor?.fullName||"System"}
          <Typography variant="body2" color="text.secondary">{new Date(h.createdAt).toLocaleString("en-IN")}</Typography>
          <Divider/>
        </Box>)}
      </Card>
    </>}
    <Dialog open={!!pending} onClose={()=>!busy&&confirm(undefined)}>
      <DialogTitle>{pending?.enabled?"Disable":"Enable"} {pending?.name}?</DialogTitle>
      <DialogContent>{pending?.enabled?"Users will lose operational access, including linked workflows. Existing records will be retained.":"Users with the required permissions will regain access."}</DialogContent>
      <DialogActions><Button disabled={busy} onClick={()=>confirm(undefined)}>Cancel</Button>
        <Button variant="contained" disabled={busy} onClick={()=>pending&&save(pending)}>Confirm change</Button></DialogActions>
    </Dialog>
    <Dialog open={!!archive} onClose={()=>view(undefined)} fullWidth>
      <DialogTitle>{archive?.name} history</DialogTitle>
      <DialogContent><Typography variant="body2">Read-only access to the latest 100 authorized records</Typography>
        {archive?.rows.map(r=><Box py={1} key={r.code||r.poNumber||r.orderNumber}>{r.code||r.poNumber||r.orderNumber} &middot; {r.status} &middot; {new Date(r.createdAt).toLocaleDateString("en-IN")}</Box>)}
        {!archive?.rows.length&&<Typography>No records found.</Typography>}
      </DialogContent>
      <DialogActions><Button onClick={()=>view(undefined)}>Close</Button></DialogActions>
    </Dialog>
  </Stack>
}
