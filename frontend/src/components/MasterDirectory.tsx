import {useEffect,useState,type FormEvent} from "react";
import {Alert,Box,Button,Card,Checkbox,Chip,Dialog,DialogActions,DialogContent,DialogTitle,FormControlLabel,LinearProgress,MenuItem,Stack,TextField,Typography} from "@mui/material";
import Add from "@mui/icons-material/Add";
import Refresh from "@mui/icons-material/Refresh";
import type {Screen} from "../navigation/registry";

type RecordRow={
  id:string;version:string;name:string;code?:string;location?:string;isDefault?:boolean;department?:string;
  active?:boolean;decimalPlaces?:number;resourceType?:string;employeeId?:string|null;userId?:string|null;value?:number
};
type Data={records:RecordRow[];departments?:string[];users?:{id:string;fullName:string}[];employees?:RecordRow[]};
type Draft=Partial<RecordRow>;
const titles:Record<string,string>={categories:"category",units:"unit",warehouses:"warehouse",departments:"department",
  employees:"employee",resources:"resource","tax-codes":"tax code","payment-terms":"payment term"};
const initial:Record<string,Draft>={
  categories:{},departments:{},warehouses:{location:"",isDefault:false},units:{code:"",decimalPlaces:3},
  employees:{code:"",department:"",userId:null,active:true},resources:{code:"",resourceType:"Equipment",employeeId:null,active:true},
  "tax-codes":{code:"",value:0,active:true},"payment-terms":{code:"",value:30,active:true}
};
export function MasterDirectory({screen,permissions}:{screen:Screen;permissions:string[]}){
  const key=screen.key,title=titles[key],path="/api/masters/"+key;
  const [data,set]=useState<Data>(),[query,search]=useState(""),[revision,refresh]=useState(0);
  const [draft,edit]=useState<Draft>(),[busy,wait]=useState(false),[error,fail]=useState(""),[message,notice]=useState("");
  const canEdit=permissions.includes("Masters:edit")&&key!=="departments";
  const canCreate=permissions.includes("Masters:create")&&(key!=="departments"||permissions.includes("Projects:configure"));
  useEffect(()=>{
    const controller=new AbortController();
    set(undefined);fail("");
    fetch(path,{signal:controller.signal}).then(async r=>{
      const result=await r.json();
      if(!r.ok)throw Error(result.error);
      if(!controller.signal.aborted)set(result);
    }).catch(e=>{if(!controller.signal.aborted)fail(e.message)});
    return ()=>controller.abort();
  },[path,revision]);
  const details=(r:RecordRow)=>{
    switch(key){
      case "units":return r.decimalPlaces+" decimal places";
      case "warehouses":return r.location||"";
      case "employees":return [r.department,data?.users?.find(u=>u.id===r.userId)?.fullName].filter(Boolean).join(" / ");
      case "resources":return [r.resourceType,data?.employees?.find(e=>e.id===r.employeeId)?.name].filter(Boolean).join(" / ");
      case "tax-codes":return r.value+"%";
      case "payment-terms":return r.value+" days";
      default:return "";
    }
  };
  const records=data?.records.filter(r=>[r.name,r.code,details(r)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  function start(record?:RecordRow){
    notice("");fail("");
    edit(record?{...record,...(key==="warehouses"?{location:record.location||""}:{})}:{name:"",...initial[key]});
  }
  async function submit(e:FormEvent){
    e.preventDefault();
    if(!draft||busy)return;
    wait(true);fail("");
    const {id,version,...fields}=draft;
    try{
      const response=await fetch(id?path+"/"+id:path,{method:id?"PUT":"POST",
        headers:{"Content-Type":"application/json",...(version?{"If-Match":version}:{})},body:JSON.stringify(fields)});
      const result=await response.json();
      if(!response.ok)throw Error(result.error);
      notice(fields.name+" saved.");edit(undefined);search("");refresh(n=>n+1);
    }catch(e){fail((e as Error).message)}finally{wait(false)}
  }
  return <Stack gap={2}>
    <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
      <TextField size="small" label={"Search "+screen.label} value={query} onChange={e=>search(e.target.value)} sx={{flex:"1 1 220px",maxWidth:420}}/>
      <Button startIcon={<Refresh/>} onClick={()=>{notice("");refresh(n=>n+1)}}>Refresh</Button>
      {canCreate&&<Button variant="contained" startIcon={<Add/>} sx={{ml:"auto"}} disabled={!data} onClick={()=>start()}>Add {title}</Button>}
    </Stack>
    {message&&<Alert severity="success" onClose={()=>notice("")}>{message}</Alert>}
    {!draft&&error&&<Alert severity="error">{error}</Alert>}
    {!data&&!error&&<LinearProgress/>}
    {records&&<Card variant="outlined">
      <Typography sx={{px:2,py:1.5,bgcolor:"action.hover"}} variant="subtitle2">{records.length} of {data?.records.length} records</Typography>
      {!records.length&&<Typography p={3} color="text.secondary">{query?"No matching records.":"No records yet."}</Typography>}
      {records.map(r=><Stack key={r.id} direction="row" alignItems="center" flexWrap="wrap" gap={1.5} sx={{px:2,py:1.5,borderTop:"1px solid",borderColor:"divider"}}>
        {r.code&&<Chip size="small" label={r.code} variant="outlined"/>}
        <Box flex="1 1 160px" sx={{overflowWrap:"anywhere"}}><Typography fontWeight={600}>{r.name}</Typography>
          <Typography variant="body2" color="text.secondary">{details(r)}</Typography></Box>
        {r.isDefault&&<Chip size="small" color="primary" label="Default"/>}
        {r.active!==undefined&&<Chip size="small" color={r.active?"success":"default"} label={r.active?"Active":"Inactive"}/>}
        {canEdit&&<Button aria-label={"Edit "+r.name} onClick={()=>start(r)}>Edit</Button>}
      </Stack>)}
    </Card>}
    <Dialog open={!!draft} fullWidth maxWidth="sm" onClose={()=>{if(!busy){edit(undefined);fail("")}}}>
      {draft&&<Box component="form" onSubmit={submit}>
        <DialogTitle>{draft.id?"Edit":"Add"} {title}</DialogTitle>
        <DialogContent><Stack spacing={2} mt={1}>
          {error&&<Alert severity="error">{error}</Alert>}
          {"code" in draft&&<TextField required label="Code" disabled={!!draft.id} value={draft.code} inputProps={{maxLength:key==="units"?12:32}} onChange={e=>edit({...draft,code:e.target.value})}/>}
          <TextField required label="Name" value={draft.name} onChange={e=>edit({...draft,name:e.target.value})}/>
          {key==="units"&&<TextField required type="number" label="Decimal places" inputProps={{min:0,max:6}} value={draft.decimalPlaces??""} onChange={e=>edit({...draft,decimalPlaces:e.target.value===""?undefined:Number(e.target.value)})}/>}
          {key==="warehouses"&&<>
            <TextField label="Location" value={draft.location} onChange={e=>edit({...draft,location:e.target.value})}/>
            <FormControlLabel label="Default for receiving and opening stock" control={<Checkbox checked={draft.isDefault} disabled={!canEdit} onChange={e=>edit({...draft,isDefault:e.target.checked})}/>}/>
          </>}
          {key==="employees"&&<>
            <TextField required select label="Department" value={draft.department} onChange={e=>edit({...draft,department:e.target.value})}>
              {data?.departments?.map(d=><MenuItem key={d} value={d}>{d}</MenuItem>)}
            </TextField>
            <TextField select label="Linked user" value={draft.userId||""} onChange={e=>edit({...draft,userId:e.target.value||null})}>
              <MenuItem value="">No login</MenuItem>{data?.users?.map(u=><MenuItem key={u.id} value={u.id}>{u.fullName}</MenuItem>)}
            </TextField>
          </>}
          {key==="resources"&&<>
            <TextField select label="Resource type" value={draft.resourceType} onChange={e=>edit({...draft,resourceType:e.target.value,employeeId:null})}>
              {["Employee","Equipment","Work area","Other"].map(t=><MenuItem key={t} value={t}>{t}</MenuItem>)}
            </TextField>
            {draft.resourceType==="Employee"&&<TextField select required label="Employee" value={draft.employeeId||""} onChange={e=>edit({...draft,employeeId:e.target.value})}>
              {data?.employees?.filter(r=>r.active||r.id===draft.employeeId).map(r=><MenuItem key={r.id} value={r.id}>{r.code} / {r.name}</MenuItem>)}
            </TextField>}
          </>}
          {"value" in draft&&<TextField required type="number" label={key==="tax-codes"?"Tax rate (%)":"Credit days"} inputProps={{min:0,max:key==="tax-codes"?100:3650,step:key==="tax-codes"?0.001:1}} value={draft.value??""} onChange={e=>edit({...draft,value:e.target.value===""?undefined:Number(e.target.value)})}/>}
          {"active" in draft&&<FormControlLabel label="Active" control={<Checkbox checked={draft.active} onChange={e=>edit({...draft,active:e.target.checked})}/>}/>}
        </Stack></DialogContent>
        <DialogActions><Button disabled={busy} onClick={()=>{edit(undefined);fail("")}}>Cancel</Button><Button type="submit" variant="contained" disabled={busy}>Save {title}</Button></DialogActions>
      </Box>}
    </Dialog>
  </Stack>
}
