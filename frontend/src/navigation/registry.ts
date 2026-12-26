import {matchPath} from "react-router-dom";
export type Access = {permissions:string[]; roles:string[]; enabledModules?:string[]; moduleAdmin?:boolean; workforce?:boolean; operationsReady?:boolean; inventoryReady?:boolean; procurementReady?:boolean; navigation?:{compact:boolean;multi:boolean}};
export type ModuleKey = "dashboard"|"masters"|"procurement"|"inventory"|"production"|"sales"|
  "projects"|"quality"|"maintenance"|"finance"|"reports"|"settings";
type FeatureStatus = "available"|"development"|"planned"|"disabled";
type Definition = {
  key:string; label:string; path:string; page:string; permissions:string[];
  status?:FeatureStatus; entitlement?:ModuleKey; description?:string; keywords?:string; aliases?:string[]; any?:string[]; admin?:boolean;
  tab?:number; project?:string; plan?:string;
};
export type Screen = Definition & {parentKey:ModuleKey; order:number; report:boolean; status:FeatureStatus};
export type Group = {key:ModuleKey; label:string; description:string; dependencies:ModuleKey[];
  status:FeatureStatus; children:Screen[]};
const screen=(key:string,label:string,path:string,page:string,permissions:string[],extra:Partial<Definition>={}):Definition =>
  ({key,label,path,page,permissions,...extra});
const project=(key:string,label:string,path:string,tab:string,keywords="",permissions:string[]=[],plan?:string)=>
  screen(key,label,path,"Project Management",["Projects:view",...permissions],{project:tab,keywords,plan});
const finance=["Projects:finance"], costs=[...finance,"ProjectCosts:view"];
const setting=(key:string,label:string,tab:number,extra:Partial<Definition>={})=>
  screen(key,label,tab?"/settings/"+key:"/settings","Settings",["Settings:view"],{tab,...extra});
const group=(key:ModuleKey,label:string,description:string,children:Definition[],dependencies:ModuleKey[]=[],status:Group["status"]="available"):Group=>
  ({key,label,description,dependencies,status,children:children.map((child,index)=>({
    ...child,parentKey:key,order:index+1,status:child.status??"available",
    description:child.description??description,
    report:reportKeys.has(child.key)
  }))});
const reportKeys=new Set(["operations-report","purchase-reports","inventory-reports","project-reports","planning-reports"]);
function directory(key:string,label:string,description:string,keywords="",staff=false){
  return screen(key,label,"/masters/"+key,"Directory",staff?["Masters:view","Settings:view"]:["Masters:view"],{description,keywords,admin:staff});
}
const buying=(key:string,label:string,keywords:string,extra:string[]=[])=>screen(key,label,"/procurement/"+key,"Buying",["Purchase:view",...extra],{keywords,description:"Manage supplier sourcing, material receipts and settlements."});
const inventory=(key:string,label:string,keywords:string,description:string)=>
  screen(key,label,"/inventory/"+key,"Inventory",["Inventory:view"],{keywords,description});
const operations=(key:string,label:string,grant:string)=>screen(key+"-operations",label,"/"+key+"/operations","Operations",key==="sales"?["Sales:view","SalesFulfillment:view"]:[grant+":view"]);
const overview=(key:ModuleKey,label:string,permission:string,description:string,path="/"+key)=>
  screen(key+"-overview",label,path,"Overview",[permission+":view"],{description,entitlement:key});
export const groups=[
  group("dashboard","Dashboard","Business activity and alerts",[
    screen("overview","Business Overview","/dashboard","Dashboard",["Dashboard:view"])
  ]),
  group("masters","Master Data","Materials and business partners",[
    screen("items","Item Master","/masters/items","Items",["Masters:view"],{keywords:"items material stock",aliases:["/items"]}),
    directory("categories","Item Categories","Classify materials and products without changing their stock.","classification"),
    directory("units","Units of Measure","Maintain unit codes and decimal precision.","uom measurement"),
    screen("suppliers","Supplier Master","/masters/suppliers","Suppliers",["Masters:view"],{keywords:"suppliers vendor",aliases:["/suppliers"]}),
    screen("customers","Customer Master","/masters/customers","Customers",["Masters:view"],{keywords:"customers client",aliases:["/customers"]}),
    directory("warehouses","Warehouses","Manage stock locations and the default receiving warehouse.","stores godown"),
    directory("departments","Departments","Shared with project planning and approval rules.","division"),
    directory("employees","Employee Master","Manage operational employee records and optional login links.","staff personnel",true),
    directory("resources","Resource Master","Register employees, equipment and work areas.","equipment machines",true),
    directory("tax-codes","Tax Codes","Maintain percentage presets for purchase and sales orders.","gst tax rate"),
    directory("payment-terms","Payment Terms","Maintain purchase payment terms and credit days.","credit days"),
  ]),
  group("procurement","Procurement","Purchasing and receipts",[
    overview("procurement","Purchase Dashboard","Purchase","Order value, incoming purchases and delivery delays."),
    buying("requisitions","Purchase Requisitions","pr material request"),
    buying("rfqs","Request for Quotation","rfq sourcing"),
    buying("quotations","Supplier Quotations","vendor offers"),
    buying("comparison","Quotation Comparison","compare quotes award"),
    screen("po","Purchase Orders","/procurement/purchase-orders","Purchases",["Purchase:view"],{keywords:"po purchases",aliases:["/purchases"]}),
    buying("goods-receipts","Goods Receipts","grn goods received note receive material"),
    buying("returns","Purchase Returns","return supplier"),
    {...buying("invoices","Supplier Invoices","vendor bill"),any:["SupplierInvoices:create","SupplierPayments:create"]},
    buying("payments","Supplier Payments","settlements",["SupplierPayments:create"]),
    buying("purchase-reports","Purchase Reports","procurement report"),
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
    screen("branches","Branch Transfers","/inventory/branches","Controls",["Inventory:view","Branches:view"],{keywords:"branch warehouse permissions consolidation"}),
    inventory("inventory-reports","Inventory Reports","export excel report","Review stock, valuation and movement history.")
  ],["masters"]),
  group("production","Production","Manufacturing orders",[overview("production","Production Dashboard","Production","Production schedules, material requirements and recorded losses."),operations("production","Production Orders & BOM","Production")],["masters","inventory"]),
  group("sales","Sales","Customer orders",[
    overview("sales","Sales Dashboard","Sales","Confirmed order value, drafts and six months of order activity.","/sales/dashboard"),
    operations("sales","Dispatch & Billing","Sales"),
    screen("so","Sales Orders","/sales/sales-orders","Sales",["Sales:view"],{keywords:"so customer orders",aliases:["/sales"]})
  ],["masters"]),
  group("projects","Project Management","Investment and execution",[
    {...project("portfolio","Project Dashboard","/projects","Dashboard"),aliases:["/project-management"]},
    project("proposals","Project Proposals","/projects/proposals","Proposals","",finance),
    project("approvals","Project Approvals","/projects/approvals","Approvals","my approvals",finance),
    project("configuration","Project Configuration","/projects/configuration","Configuration","",["Projects:configure"]),
    project("master","Project Master","/projects/master","Project Master"),
    project("budgets","Project Budgets","/projects/budgets","Project Master","",finance,"Budget"),
    project("planning","Project Planning","/projects/planning","Project Master","wbs work breakdown structure gantt kanban calendar progress tasks",[],"WBS"),
    project("milestones","Tasks and Milestones","/projects/milestones","Project Master","",[],"Milestones"),
    project("project-purchases","Project Procurement","/projects/procurement","Project Master","grn goods receipts returns",[...costs,"Purchase:view"],"Procurement"),
    project("costing","Project Costing","/projects/costing","Project Master","expenses",costs,"Costs")
  ],["masters"]),
  group("quality","Quality Management","Inspection and corrective action",[operations("quality","Inspections & Corrections","Quality")],["masters"]),
  group("maintenance","Maintenance","Equipment service",[operations("maintenance","Equipment & Service","Maintenance")],["masters"]),
  group("finance","Finance and Expenses","Operational finance",[overview("finance","Finance Dashboard","Expenses","Operational expenses and authorized supplier balances by currency."),operations("finance","Journal & Trial Balance","Journals")],["masters"]),
  group("reports","Reports and Analytics","Authorized reports",[
    screen("operations-report","Operations Summary","/reports/operations","OperationsReport",[]),
    screen("catalog","Report Catalog","/reports","Reports",[]),
    project("project-reports","Project Reports","/reports/projects","Reports","new project approval report investment analysis report",[...finance,"Projects:generate"]),
    project("planning-reports","Planning Reports","/reports/planning","Project Master","schedule",["Projects:generate","Projects:export"],"Planning reports")
  ]),
  group("settings","Settings and Administration","Company and access controls",[
    setting("company","Company Profile",0,{keywords:"financial year"}),
    screen("payroll","Attendance & Payroll","/settings/payroll","Controls",["Payroll:view"],{keywords:"staff salary leave HR"}),
    screen("workflow","Approval Inbox","/settings/workflow","Controls",["Workflow:view"],{keywords:"reminders escalation review"}),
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
export const quickActions:Partial<Record<ModuleKey,string[]>>={
  procurement:["po","requisitions","goods-receipts","purchase-reports","project-purchases"],
  sales:["so","customers"],inventory:["stock-overview","ledger","receipts","issues","inventory-reports","items"],
  production:["inventory-overview","items"],finance:["invoices","payments","costing","project-reports","planning-reports"]
};

const normalize=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
function rank(group:Group,screen:Screen,q:string){
  const label=normalize(screen.label);
  const words=normalize([label,group.label,screen.keywords].join(" ")).split(" ");
  if(label===q)return 0;
  if(words.includes(q))return 1;
  if(label.startsWith(q))return 2;
  return q.split(" ").every(part=>words.some(word=>word.startsWith(part)))?3:Infinity;
}

export function visible(access:Access, query=""){
  const q=normalize(query);
  if(query.trim()&&!q)return [];
  const has=(p:string)=>access.permissions.includes(p);
  const enabled=(key:string)=>access.enabledModules?.includes(key)===true;
  const authorized=groups.filter(g=>g.status==="available"&&enabled(g.key)&&g.dependencies.every(enabled))
    .map(g=>({...g,children:g.children.filter(s=>
    (!["employees","resources"].includes(s.key)||access.workforce===true)&&
    (s.page!=="OperationsReport"||access.operationsReady===true&&groups.some(source=>enabled(source.key)&&source.dependencies.every(enabled)&&source.children.some(child=>child.page==="Operations"&&child.permissions.every(has))))&&
    (!["Operations","Controls"].includes(s.page)||access.operationsReady===true)&&
    (s.page!=="Inventory"||access.inventoryReady===true)&&
    (s.page!=="Buying"||access.procurementReady===true)&&
    (s.key!=="documents"||enabled("sales")||enabled("procurement"))&&
    (s.key!=="project-purchases"||enabled("procurement"))&&
    (!(s.project||s.key==="project")||enabled("projects"))&&
    (!s.status||s.status==="available")&&s.permissions.every(has)&&(!s.any||s.any.some(has))&&
    (!s.admin||access.moduleAdmin===true)
  )}));
  // Determine catalog visibility from authorized destinations before filtering by query.
  const hasReports=authorized.some(g=>g.children.some(s=>s.report));
  return authorized.map(g=>{
    const children=g.children.filter(s=>(s.key!=="catalog"||hasReports)&&(!q||rank(g,s,q)<Infinity));
    if(q)children.sort((a,b)=>rank(g,a,q)-rank(g,b,q));
    return {...g,children};
  }).filter(g=>g.children.length).sort((a,b)=>q?rank(a,a.children[0],q)-rank(b,b.children[0],q):0);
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
