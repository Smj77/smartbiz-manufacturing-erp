import {matchPath} from "react-router-dom";
export type Access = {permissions:string[]; roles:string[]; enabledModules?:string[]; moduleAdmin?:boolean; workforce?:boolean; inventoryReady?:boolean; procurementReady?:boolean; navigation?:{compact:boolean;multi:boolean}};
export type Screen = {
  key:string; label:string; path:string; page:string; permissions:string[];
  status?:"available"|"development"|"planned"|"disabled"; entitlement?:string; description?:string; keywords?:string; aliases?:string[]; any?:string[]; admin?:boolean;
  tab?:number; project?:string; plan?:string;
};
type Group = {key:string; label:string; description:string; dependencies:string[];
  status:"available"|"planned"|"development"|"disabled"; children:Screen[]};
const screen=(key:string,label:string,path:string,page:string,permissions:string[],extra:Partial<Screen>={}):Screen =>
  ({key,label,path,page,permissions,...extra});
const project=(key:string,label:string,path:string,tab:string,keywords="",permissions:string[]=[],plan?:string)=>
  screen(key,label,path,"Project Management",["Projects:view",...permissions],{project:tab,keywords,plan});
const finance=["Projects:finance"], costs=[...finance,"ProjectCosts:view"];
const setting=(key:string,label:string,tab:number,extra:Partial<Screen>={})=>
  screen(key,label,tab?"/settings/"+key:"/settings","Settings",["Settings:view"],{tab,...extra});
const group=(key:string,label:string,description:string,children:Screen[],dependencies:string[]=[],status:Group["status"]="available"):Group=>
  ({key,label,description,children,dependencies,status});
function directory(key:string,label:string,description:string,keywords="",staff=false){
  return screen(key,label,"/masters/"+key,"Directory",staff?["Masters:view","Settings:view"]:["Masters:view"],{description,keywords,admin:staff});
}
const buying=(key:string,label:string,keywords:string,extra:string[]=[])=>screen(key,label,"/procurement/"+key,"Buying",["Purchase:view",...extra],{keywords,description:"Manage supplier sourcing, material receipts and settlements."});
const inventory=(key:string,label:string,keywords:string,description:string)=>
  screen(key,label,"/inventory/"+key,"Inventory",["Inventory:view"],{keywords,description});
const overview=(key:string,label:string,permission:string,description:string,path="/"+key)=>
  screen(key+"-overview",label,path,"Overview",[permission+":view"],{description,entitlement:key});
export const groups=[
  group("dashboard","Dashboard","Business activity and alerts",[
    screen("overview","Business Overview","/dashboard","Dashboard",["Dashboard:view"])
  ]),
  group("masters","Master Data","Materials and business partners",[
    screen("items","Item Master","/masters/items","Items",["Masters:view"],{keywords:"items material stock",aliases:["/items"]}),
    directory("categories","Item Categories","Classify materials and products without changing their stock.","classification"),
    directory("units","Units of Measure","Maintain unit codes and decimal precision.","uom measurement"),
    directory("warehouses","Warehouses","Manage stock locations and the default receiving warehouse.","stores godown"),
    directory("departments","Departments","Shared with project planning and approval rules.","division"),
    directory("employees","Employee Master","Manage operational employee records and optional login links.","staff personnel",true),
    directory("resources","Resource Master","Register employees, equipment and work areas.","equipment machines",true),
    directory("tax-codes","Tax Codes","Maintain percentage presets for purchase and sales orders.","gst tax rate"),
    directory("payment-terms","Payment Terms","Maintain purchase payment terms and credit days.","credit days"),
    screen("suppliers","Supplier Master","/masters/suppliers","Suppliers",["Masters:view"],{keywords:"suppliers vendor",aliases:["/suppliers"]}),
    screen("customers","Customer Master","/masters/customers","Customers",["Masters:view"],{keywords:"customers client",aliases:["/customers"]})
  ]),
  group("procurement","Procurement","Purchasing and receipts",[
    overview("procurement","Purchase Dashboard","Purchase","Order value, incoming purchases and delivery delays."),
    buying("requisitions","Purchase Requisitions","pr material request"),
    buying("rfqs","Request for Quotation","rfq sourcing"),
    buying("quotations","Supplier Quotations","vendor offers"),
    buying("comparison","Quotation Comparison","compare quotes award"),
    buying("goods-receipts","Goods Receipts","grn receive material"),
    buying("returns","Purchase Returns","return supplier"),
    {...buying("invoices","Supplier Invoices","vendor bill"),any:["SupplierInvoices:create","SupplierPayments:create"]},
    buying("payments","Supplier Payments","settlements",["SupplierPayments:create"]),
    buying("purchase-reports","Purchase Reports","procurement report"),
    screen("po","Purchase Orders","/procurement/purchase-orders","Purchases",["Purchase:view"],{keywords:"po purchases",aliases:["/purchases"]})
  ],["masters"]),
  group("inventory","Inventory","Stock control",[
    overview("inventory","Inventory Dashboard","Inventory","Stock availability and recent ledger movements."),
    inventory("stock-overview","Stock Overview","on hand available balances","Warehouse balances, allocations and available quantities."),
    inventory("ledger","Stock Ledger","movements transactions","All posted inventory movements, including purchases and projects."),
    inventory("receipts","Material Receipts","inward","Receive non-PO stock. Use Procurement for purchase receipts."),
    inventory("issues","Material Issues","outward consumption","Issue available material or consume a reservation."),
    inventory("transfers","Stock Transfers","inter warehouse","Move material between warehouses in a single transaction."),
    inventory("adjustments","Stock Adjustments","correction","Submit quantity corrections for independent review."),
    inventory("counts","Physical Stock Counting","stocktake cycle count","Record the physical quantity and review discrepancies."),
    inventory("lots","Lot and Batch Tracking","expiry lot batch","Inspect batches by location and expiry date."),
    inventory("serials","Serial Number Tracking","trace serial number","Trace serialized units through receipts, transfers and issues."),
    inventory("reservations","Material Reservations","held allocated","Reserve material, release holds or issue reserved stock."),
    inventory("reorder","Reorder Planning","shortage replenishment","Compare usable stock across warehouses with item minimums."),
    inventory("valuation","Inventory Valuation","standard cost","Value stock at current standard cost in company currency."),
    inventory("inventory-reports","Inventory Reports","export excel report","Review stock, valuation and movement history.")
  ],["masters"]),
  group("production","Production","Manufacturing orders",[overview("production","Production Dashboard","Production","Production status and overdue work.")],["masters","inventory"]),
  group("sales","Sales","Customer orders",[
    overview("sales","Sales Dashboard","Sales","Customer orders and confirmed order value.","/sales/dashboard"),
    screen("so","Sales Orders","/sales/sales-orders","Sales",["Sales:view"],{keywords:"so",aliases:["/sales"]})
  ],["masters"]),
  group("projects","Project Management","Investment and execution",[
    {...project("portfolio","Project Dashboard","/projects","Dashboard"),aliases:["/project-management"]},
    project("proposals","Project Proposals","/projects/proposals","Proposals","",finance),
    project("approvals","Project Approvals","/projects/approvals","Approvals","my approvals",finance),
    project("configuration","Project Configuration","/projects/configuration","Configuration","",["Projects:configure"]),
    project("master","Project Master","/projects/master","Project Master"),
    project("budgets","Project Budgets","/projects/budgets","Project Master","",finance,"Budget"),
    project("planning","Project Planning","/projects/planning","Project Master","wbs gantt kanban calendar progress tasks",[],"WBS"),
    project("milestones","Tasks and Milestones","/projects/milestones","Project Master","",[],"Milestones"),
    project("project-purchases","Project Procurement","/projects/procurement","Project Master","grn goods receipts returns",[...costs,"Purchase:view"],"Procurement"),
    project("costing","Project Costing","/projects/costing","Project Master","expenses",costs,"Costs")
  ],["masters"]),
  group("quality","Quality Management","Inspection and corrective action",[],["masters"],"planned"),
  group("maintenance","Maintenance","Equipment service",[],["masters"],"planned"),
  group("finance","Finance and Expenses","Operational finance",[overview("finance","Finance Dashboard","Expenses","Recorded expenses net of reversals, attributed to the original expense date.")],["masters"]),
  group("reports","Reports and Analytics","Authorized reports",[
    screen("catalog","Report Catalog","/reports","Reports",[]),
    project("project-reports","Project Reports","/reports/projects","Reports","new project approval report investment analysis",[...finance,"Projects:generate"]),
    project("planning-reports","Planning Reports","/reports/planning","Project Master","schedule",["Projects:generate","Projects:export"],"Planning reports")
  ]),
  group("settings","Settings and Administration","Company and access controls",[
    setting("company","Company Profile",0,{keywords:"financial year"}),
    setting("modules","Module Configuration",10,{admin:true,keywords:"activation entitlement"}),
    setting("users","User Management",1,{admin:true}),
    setting("roles","Roles and Permissions",2,{admin:true,keywords:"rbac"}),
    setting("application","Application Configuration",3),
    setting("notifications","Notification Settings",4),
    setting("audit","Security and Audit Logs",5,{admin:true}),
    setting("backups","Backup Preferences",6,{admin:true,permissions:["BackupRecovery:view"]}),
    setting("system","System Information",7),
    setting("documents","Document Templates & Numbering",8,{any:["DocumentTemplates:manage","DocumentSequences:manage"]}),
    setting("project","Project Configuration",9,{permissions:["Projects:view","Projects:configure"]})
  ])
];
export const screens=groups.flatMap(g=>g.children);
export function visible(access:Access, query=""){
  const q=query.trim().toLowerCase();
  const has=(p:string)=>access.permissions.includes(p);
  const enabled=(key:string)=>!access.enabledModules||access.enabledModules.includes(key);
  return groups.filter(g=>g.status==="available"&&enabled(g.key)).map(g=>({...g,children:g.children.filter(s=>
    (!["employees","resources"].includes(s.key)||access.workforce===true)&&
    (!["modules","employees","resources"].includes(s.key)||access.moduleAdmin===true)&&
    (s.page!=="Inventory"||access.inventoryReady===true)&&
    (s.key!=="catalog"||(
      (enabled("inventory")&&access.inventoryReady&&has("Inventory:view"))||
      (enabled("procurement")&&access.procurementReady&&has("Purchase:view"))||
      (enabled("projects")&&has("Projects:view")&&has("Projects:generate")&&(has("Projects:finance")||has("Projects:export")))
    ))&&
    (s.page!=="Buying"||access.procurementReady===true)&&
    (s.key!=="documents"||enabled("sales")||enabled("procurement"))&&
    (s.key!=="project-purchases"||enabled("procurement"))&&
    (!(s.project||s.key==="project")||enabled("projects"))&&
    (!s.status||s.status==="available")&&s.permissions.every(has)&&(!s.any||s.any.some(has))&&
    (!s.admin||access.roles.some(r=>["Company Admin","Super Admin"].includes(r)))&&
    [g.label,s.label,s.keywords||""].some(t=>q.length===2?t.toLowerCase().split(/\s+/).some(w=>w.startsWith(q)):t.toLowerCase().includes(q))
  )})).filter(g=>g.children.length);
}
export const forms:Record<string,[string,string,string]> = {
  "New Item":["items","/new","Masters:create"],
  "New Supplier":["suppliers","/new","Masters:create"],
  "New Customer":["customers","/new","Masters:create"],
  "New Supplier Site":["suppliers","/:id/sites","Masters:create"],
  "New Customer Site":["customers","/:id/sites","Masters:create"],
  "New Purchase Order":["po","/new","Purchase:create"],
  "New Sales Order":["so","/new","Sales:create"],
  "Edit Purchase Order":["po","/:id/edit","Purchase:edit"],
  "Edit Sales Order":["so","/:id/edit","Sales:edit"],
  "View Purchase Order":["po","/:id","Purchase:view"],
  "View Sales Order":["so","/:id","Sales:view"]
};
export function url(page:string,id=""){
  const form=forms[page];
  return form?screens.find(s=>s.key===form[0])!.path+form[1].replace(":id",id):screens.find(s=>s.page===page)!.path;
}
type Route={screen:Screen;page:string;id?:string;redirect?:string};
export function resolve(path:string,access:Access):Route|undefined{
  const allowed=visible(access).flatMap(g=>g.children);
  const home=allowed[0];
  if(!home)return;
  if(path==="/")return {screen:home,page:home.page,redirect:home.path};
  for(const screen of allowed){
    const {page}=screen;
    if(path===screen.path)return {screen,page};
    if(screen.aliases?.includes(path))return {screen,page,redirect:screen.path};
    if(screen.project && !["Dashboard","Configuration"].includes(screen.project)){
      const pattern=projectPath(screen,":id");
      const id=matchPath(pattern,path)?.params.id;
      if(id && (/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)|| (id==="new"&&screen.key==="proposals"&&access.permissions.includes("Projects:create"))))return {screen,page,id};
    }
    for(const [name,[key,suffix,permission]] of Object.entries(forms)){
      if(key!==screen.key)continue;
      const match=matchPath(screen.path+suffix,path);
      if(match){
        if(!access.permissions.includes(permission))return;
        const id=match.params.id;
        if(id&&!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id))return;
        return {screen,page:name,id};
      }
    }
  }
}
export function projectPath(s:Screen,id=""){
  return !id?s.path:s.plan?"/projects/"+id+"/"+(s.key==="planning-reports"?s.key:s.path.split("/").pop()):s.path+"/"+id;
}
