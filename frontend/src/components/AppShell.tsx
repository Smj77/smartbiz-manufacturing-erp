import {useEffect,useRef,useState,type ReactNode} from "react";
import {Snackbar,Box,Badge,Drawer,IconButton,Menu,MenuItem,TextField,Tooltip,Typography,Collapse,ListItemButton,Breadcrumbs,Link,useMediaQuery} from "@mui/material";
import {FactoryOutlined,WarehouseOutlined,AccountBalanceWalletOutlined,AccountCircleOutlined,NotificationsNoneOutlined,Search,Menu as MenuIcon,ChevronRight,ExpandMore,MenuOpen,DashboardOutlined,Inventory2Outlined,ShoppingCartOutlined,ReceiptLongOutlined,AccountTreeOutlined,AssessmentOutlined,SettingsOutlined,Logout,ViewAgendaOutlined} from "@mui/icons-material";
import {useNavigate} from "react-router-dom";
import {visible,type Access,type Screen} from "../navigation/registry";

const icons:Record<string,typeof DashboardOutlined>={production:FactoryOutlined,inventory:WarehouseOutlined,finance:AccountBalanceWalletOutlined,dashboard:DashboardOutlined,masters:Inventory2Outlined,procurement:ShoppingCartOutlined,sales:ReceiptLongOutlined,projects:AccountTreeOutlined,reports:AssessmentOutlined,settings:SettingsOutlined};
type Props={
  session:Access & {user:{companyName:string;fullName:string}};
  screen?:Screen; detail?:string; children:ReactNode;
  notifications:{id:string;kind:string;number:string}[];
  onOpenActivity:(kind:string,id:string)=>void; onLogout:()=>void;
};
const row={borderRadius:1.5,mb:.4,gap:1.25,px:1.25,minHeight:42,fontSize:14,
  "&:hover":{bgcolor:"#ffffff12"},"&.Mui-selected, &.Mui-selected:hover":{bgcolor:"#125076",color:"white"},
  "&.Mui-focusVisible":{outline:"2px solid #65e5d0",outlineOffset:-2}};
export function AppShell({session,screen,detail,children,notifications,onOpenActivity,onLogout}:Props){
  const navigate=useNavigate();
  const desktop=useMediaQuery("(min-width:1100px)");
  const [mobile,show]=useState(false),[compact,collapse]=useState(session.navigation?.compact??false),[multi,toggle]=useState(session.navigation?.multi??true);
  const [failed,error]=useState(false);
  const saved=useRef({compact,multi});
  const queue=useRef(Promise.resolve());
  useEffect(()=>{
    if(saved.current.compact===compact&&saved.current.multi===multi)return;
    saved.current={compact,multi};
    queue.current=queue.current.then(async()=>{
      const res=await fetch("/api/modules/navigation",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({compact,multi})});
      if(!res.ok)throw Error();
    }).catch(()=>error(true));
  },[compact,multi]);
  const mini=desktop&&compact,width=mini?72:280;
  const [query,search]=useState("");
  const [profile,account]=useState<HTMLElement|null>(null),[alerts,notify]=useState<HTMLElement|null>(null);
  const groups=visible(session),results=visible(session,query);
  const current=groups.find(g=>g.children.some(s=>s.key===screen?.key));
  const [expanded,set]=useState<string[]>([]);
  useEffect(()=>{
    if(current)set(old=>multi?[...new Set([...old,current.key])]:[current.key]);
    show(false);search("");
  },[screen?.key,multi]);
  function go(path:string){show(false);search("");navigate(path)}
  const settings=groups.find(g=>g.key==="settings");
  const sidebar=<Box sx={{height:"100dvh",display:"flex",flexDirection:"column",color:"#dceaf5",bgcolor:"#002d56",p:1.25}}>
    <Box display="flex" alignItems="center" justifyContent="space-between" px={.75} py={1.5}>
      {!mini&&<Box><Typography fontWeight={800} fontSize={20} lineHeight={1.1}>SmartBiz</Typography>
      <Typography fontSize={10} letterSpacing={1.6} color="#9bbad3">MANUFACTURING ERP</Typography></Box>}
      <Tooltip title={mini?"Expand navigation":"Collapse navigation"}><IconButton color="inherit" onClick={()=>desktop?collapse(!compact):show(false)}>{mini?<MenuIcon/>:<MenuOpen/>}</IconButton></Tooltip>
    </Box>
    {mini?<Tooltip title="Search modules"><IconButton color="inherit" onClick={()=>collapse(false)}><Search/></IconButton></Tooltip>:
      <TextField size="small" placeholder="Search modules..." value={query} onChange={e=>search(e.target.value)}
        onKeyDown={e=>{if(e.key==="Escape")search("");if(e.key==="Enter"&&results.length)go(results[0].children[0].path)}}
        inputProps={{"aria-label":"Search SmartBiz modules"}} InputProps={{startAdornment:<Search fontSize="small" sx={{mr:1,color:"text.secondary"}}/>}}
        sx={{mx:.5,my:1,"& .MuiOutlinedInput-root":{bgcolor:"white"}}}/>}
    {!mini&&<Box display="flex" alignItems="center" justifyContent="space-between" pl={1.25} color="#a3bfd7">
      <Typography fontSize={10} letterSpacing={1.5}>WORKSPACE</Typography>
      <Tooltip title={multi?"Expand one module at a time":"Allow multiple open modules"}><IconButton size="small" color="inherit" onClick={()=>toggle(!multi)}><ViewAgendaOutlined fontSize="small"/></IconButton></Tooltip>
    </Box>}
    <Box component="nav" aria-label="Business modules" sx={{flex:1,overflowY:"auto",scrollbarWidth:"thin",scrollbarColor:"#476889 transparent",pt:1}}>
      {!results.length&&<Typography role="status" sx={{p:2}}>No matching screens</Typography>}
      {results.map(g=>{
        const Icon=icons[g.key]||DashboardOutlined,open=!mini&&(!!query.trim()||expanded.includes(g.key));
        return <Box key={g.key}>
          <Tooltip title={mini?g.label:""} placement="right"><ListItemButton aria-label={g.label} selected={g.key===current?.key} aria-expanded={open}
            sx={{...row,fontWeight:600,justifyContent:mini?"center":"flex-start"}}
            onClick={()=>{collapse(false);search("");set(open?expanded.filter(k=>k!==g.key):multi?[...expanded,g.key]:[g.key])}}>
            <Icon fontSize="small" sx={{color:g.key===current?.key?"#57e2cc":"#acc9df"}}/>
            {!mini&&<><Box flex={1}>{g.label}</Box>{open?<ExpandMore fontSize="small"/>:<ChevronRight fontSize="small"/>}</>}
          </ListItemButton></Tooltip>
          <Collapse in={open} timeout={140} unmountOnExit>
            {g.children.map(s=><ListItemButton key={s.key} selected={s.key===screen?.key} aria-current={s.key===screen?.key?"page":undefined}
              onClick={()=>go(s.path)} sx={{...row,ml:2.25,pl:2.5,fontSize:13,minHeight:36,borderLeft:"2px solid",borderColor:s.key===screen?.key?"#46ddc1":"#244e72"}}>{s.label}</ListItemButton>)}
          </Collapse>
        </Box>
      })}
    </Box>
    <Box display="flex" alignItems="center" borderTop="1px solid #315373" pt={1} justifyContent="center">
      {!mini&&<Box flex={1} minWidth={0} pl={1}><Typography noWrap fontSize={14} fontWeight={600}>{session.user.companyName}</Typography><Typography noWrap variant="caption">{session.user.fullName}</Typography></Box>}
      <Tooltip title="Sign out"><IconButton color="inherit" onClick={onLogout}><Logout fontSize="small"/></IconButton></Tooltip>
    </Box>
  </Box>;
  return <Box display="flex" minHeight="100vh">
    <Snackbar open={failed} onClose={()=>error(false)} autoHideDuration={4500} message="Could not save navigation preferences."/>
    <Drawer variant={desktop?"permanent":"temporary"} open={desktop||mobile} onClose={()=>show(false)}
      sx={{displayPrint:"none",width:desktop?width:0,flexShrink:0,"& .MuiDrawer-paper":{width,maxWidth:"95vw",border:0}}}>{sidebar}</Drawer>
    <Box flex={1} minWidth={0}>
      <Box component="header" sx={{displayPrint:"none",display:"flex",alignItems:"center",position:"sticky",top:0,zIndex:1100,bgcolor:"white",borderBottom:"1px solid",borderColor:"divider",minHeight:58,px:{xs:1,md:2},gap:1}}>
        {!desktop&&<IconButton aria-label="Open navigation" onClick={()=>show(true)}><MenuIcon/></IconButton>}
        <Breadcrumbs aria-label="Breadcrumbs" separator="&rsaquo;" sx={{flex:1,fontSize:13}}>
          {current&&<Link component="button" underline="hover" onClick={()=>go(current.key==="reports"?"/reports":current.children[0].path)}>{current.label}</Link>}
          {screen&&detail&&<Link component="button" underline="hover" onClick={()=>go(screen.path)}>{screen.label}</Link>}
          <Typography fontWeight={600} fontSize={13}>{detail||screen?.label||"Access unavailable"}</Typography>
        </Breadcrumbs>
        <Typography noWrap sx={{display:{xs:"none",md:"block"},maxWidth:"25%",fontSize:14}}>{session.user.companyName}</Typography>
        <IconButton aria-label="Notifications" onClick={e=>notify(e.currentTarget)}><Badge color="warning" badgeContent={notifications.filter(n=>n.kind==="Project approval").length}><NotificationsNoneOutlined/></Badge></IconButton>
        <IconButton aria-label="Profile" onClick={e=>account(e.currentTarget)}><AccountCircleOutlined/></IconButton>
        <Menu anchorEl={profile} open={!!profile} onClose={()=>account(null)}>
          <MenuItem disabled>{session.user.fullName}</MenuItem>
          {settings&&<MenuItem onClick={()=>{account(null);go(settings.children[0].path)}}>Settings</MenuItem>}
          <MenuItem onClick={onLogout}>Sign out</MenuItem>
        </Menu>
        <Menu anchorEl={alerts} open={!!alerts} onClose={()=>notify(null)}>
          {notifications.length?notifications.slice(0,5).map(n=><MenuItem key={n.kind+n.id} onClick={()=>{notify(null);onOpenActivity(n.kind,n.id)}}>{n.kind}: {n.number}</MenuItem>):<MenuItem disabled>No recent activity</MenuItem>}
        </Menu>
      </Box>
      <Box component="main" sx={{px:{xs:1.25,sm:2},pb:3}}>{children}</Box>
    </Box>
  </Box>
}
