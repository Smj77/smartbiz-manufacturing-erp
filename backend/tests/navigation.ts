import assert from "node:assert/strict";
import {groups, screens, forms, projectPath, resolve, visible, url} from "../../frontend/src/navigation/registry";

const permissions=[...new Set([...screens.flatMap(s=>[...s.permissions,...(s.any||[])]),...Object.values(forms).map(f=>f[2])])];
const enabledModules=groups.map(g=>g.key);
const admin={enabledModules,inventoryReady:true,moduleAdmin:true,workforce:true,procurementReady:true,permissions,roles:["Company Admin"]};
const viewer={enabledModules,permissions:["Purchase:view"],roles:[]};
const id="f0413d67-26f2-4eb5-ba20-073307bc7775";
const keys=[...groups,...screens].map(s=>s.key);
assert.equal(groups.length,12);
assert.equal(new Set(keys).size,keys.length);
for(const group of groups){
  for(const dep of group.dependencies)assert(groups.some(g=>g.key===dep));
  for(const s of group.children){
    assert.equal(resolve(s.path,admin)?.screen.key,s.key);
    assert.equal(resolve(s.path,{permissions:[],roles:[]}),undefined);
    for(const path of s.aliases||[])assert.equal(resolve(path,admin)?.redirect,s.path);
    if(s.plan)assert.equal(resolve(projectPath(s,id),admin)?.screen.key,s.key);
  }
}
for(const page of Object.keys(forms))assert.equal(resolve(url(page,id),admin)?.page,page);
assert.deepEqual(visible(viewer).map(g=>g.key),["procurement"]);
assert.equal(visible(viewer,"po")[0].children[0].key,"po");
assert.equal(visible(viewer,"WBS").length,0);
assert.equal(visible(admin,"WBS")[0].children[0].key,"planning");
assert.equal(visible(admin,"investment analysis")[0].children[0].key,"project-reports");
assert.equal(resolve("/settings/users",{enabledModules,permissions,roles:[]}),undefined);
assert.equal(resolve("/procurement/purchase-orders/new",viewer),undefined);
assert.equal(resolve(url("Edit Purchase Order",id),viewer),undefined);
assert.equal(resolve("/projects/"+id+"/costing",{enabledModules,permissions:["Projects:view"],roles:[]}),undefined);
assert.equal(resolve("/procurement/requisitions",{...admin,procurementReady:false}),undefined);
assert.equal(resolve("/production",admin)?.page,"Overview");
assert.equal(visible(admin,"BOM").length,0);
const limited={...admin,enabledModules:["settings","masters","reports","dashboard","projects"]};
assert.equal(resolve("/procurement/purchase-orders",limited),undefined);
assert.equal(resolve("/projects/procurement",limited),undefined);
assert.equal(resolve("/settings/documents",limited),undefined);
assert.equal(resolve("/settings/modules",{...admin,moduleAdmin:false}),undefined);
assert.equal(resolve("/reports/projects",{...admin,enabledModules:["reports","settings"]}),undefined);
assert.equal(visible(limited,"grn").length,0);
assert.equal(resolve("/masters/employees",{...admin,workforce:false}),undefined);
assert.equal(resolve("/masters/resources",{...admin,moduleAdmin:false}),undefined);
assert.equal(resolve("/inventory/ledger",{...admin,inventoryReady:false}),undefined);
assert.equal(resolve("/inventory/ledger",limited),undefined);
assert.equal(resolve("/inventory/ledger",admin)?.screen.label,"Stock Ledger");
assert.equal(visible(viewer,"Stock Transfers").length,0);
assert.deepEqual(visible({...admin,enabledModules:undefined}),[]);
assert.equal(resolve("/settings/users",{...admin,moduleAdmin:false}),undefined);
assert.equal(resolve("/production",{...admin,enabledModules:["production","masters"]}),undefined);
assert.equal(resolve("/reports",{...viewer,procurementReady:false}),undefined);
assert.equal(resolve("/reports",{...viewer,procurementReady:true})?.screen.key,"catalog");
assert.equal(visible(admin,"  work BREAKDOWN  ")[0].children[0].key,"planning");
assert.equal(visible(admin,"purchase-order")[0].children[0].key,"po");
assert.equal(visible(admin,"GRN")[0].children[0].key,"goods-receipts");
assert.equal(visible(admin,"GST invoice").length,0);
assert.equal(visible(admin,"...").length,0);
assert.deepEqual(screens.filter(s=>s.report).map(s=>s.key),["purchase-reports","inventory-reports","project-reports","planning-reports"]);
for(const g of groups)g.children.forEach((s,i)=>{
  assert.equal(s.parentKey,g.key);
  assert.equal(s.order,i+1);
  assert.equal(resolve(s.path,{...admin,enabledModules:enabledModules.filter(k=>k!==g.key)}),undefined);
});
const purchase=groups.find(g=>g.key==="procurement")!;
purchase.status="disabled";
assert.equal(resolve("/purchases",admin),undefined);
assert.equal(resolve(url("View Purchase Order",id),admin),undefined);
assert.equal(visible(viewer,"PO").length,0);
console.log("Navigation registry, aliases, search, detail routes, disabled modules and access controls passed.");
