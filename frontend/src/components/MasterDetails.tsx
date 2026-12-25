import {useState} from "react";
import {Alert,Button,Dialog,DialogActions,DialogContent,DialogTitle,LinearProgress,Stack,TextField,Typography} from "@mui/material";

type Props={kind:"items"|"customers"|"suppliers";record:{id:string;name:string};reload:()=>Promise<void>};
type Details={version:string;fields:Record<string,string>};

export function MasterDetails({kind,record,reload}:Props){
  const [open,show]=useState(false),[busy,wait]=useState(false);
  const [data,set]=useState<Details>(),[error,fail]=useState("");
  const url="/api/masters/"+kind+"/"+record.id+"/details";
  const item=kind==="items";
  async function request(save:boolean){
    if(busy)return;
    if(!save){show(true);set(undefined)}
    wait(true);fail("");
    try{
      const response=await fetch(url,save&&data?{method:"PUT",
        headers:{"Content-Type":"application/json","If-Match":data.version},body:JSON.stringify(data.fields)}:{});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||"Record unavailable.");
      if(save){await reload();show(false)}
      else set(result);
    }catch(e){fail(e instanceof Error?e.message:"Unable to load details.")}
    finally{wait(false)}
  }
  function field(key:string,label:string,maxLength:number){
    if(!data)return null;
    return <TextField fullWidth label={label} value={data.fields[key]} disabled={busy} required={item}
      type={key==="email"?"email":"text"} multiline={key==="address"} minRows={key==="address"?2:undefined}
      inputProps={{maxLength,inputMode:item?"decimal":undefined}}
      onChange={e=>set({...data,fields:{...data.fields,[key]:e.target.value}})}/>;
  }
  return <>
    <Button size="small" aria-label={"Edit "+record.name} onClick={()=>void request(false)}>Edit</Button>
    {open&&<Dialog open fullWidth maxWidth="sm" onClose={()=>!busy&&show(false)}>
      <form onSubmit={e=>{e.preventDefault();void request(true)}}>
        <DialogTitle sx={{overflowWrap:"anywhere"}}>{record.name}</DialogTitle>
        <DialogContent>
          {busy&&<LinearProgress/>}
          <Stack gap={2} pt={1}>
            <Typography variant="body2" color="text.secondary">{item?
              "Minimum stock drives reorder planning. Selling price defaults to new sales lines. Existing orders and stock balances stay unchanged.":
              "Update the main contact. Site contacts, GSTIN and opening balance stay unchanged."}</Typography>
            {error&&<Alert severity="error" action={<Button disabled={busy} onClick={()=>void request(false)}>Reload</Button>}>{error}</Alert>}
            {item?<>{field("minimumStock","Minimum stock",19)}{field("sellingPrice","Selling price",19)}</>:
              <>{field("contactPerson","Contact person",120)}{field("phone","Phone",30)}{field("email","Email",160)}{field("address","Address",2000)}</>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={busy} onClick={()=>show(false)}>Cancel</Button>
          <Button disabled={busy||!data} variant="contained" type="submit">Save changes</Button>
        </DialogActions>
      </form>
    </Dialog>}
  </>;
}
