import express from "express";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { app } from "../src/server";
import { sha256 } from "../src/security";
import { allocate } from "../src/documents/config";
import { amounts, inWords } from "../src/documents/data";
import { chromium } from "playwright-core";
import { tmpdir } from "node:os";
import { join } from "node:path";
assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/smartbiz_docs_test_\d+$/);
const db = new PrismaClient();
app.use(express.static("../frontend/dist"));
app.get(/^\/(?!api(?:\/|$)).*/,(_,res)=>res.sendFile("index.html",{root:"../frontend/dist"}));
const server = app.listen(0, "127.0.0.1");
async function test() {
  if (!server.listening) await new Promise((resolve) => server.once("listening", resolve));
  const addr = server.address() as { port: number };
  const token = randomUUID();
  const company = await db.company.create({
    data: { name: "Engineering Test Works", address: "Test address", currencyCode: "INR" },
  });
  const companyId = company.id;
  const user = await db.user.create({
    data: { companyId, email: "test@example.invalid", fullName: "Test", passwordHash: "disabled" },
  });
  const role = await db.role.create({ data: { name: "Test Role", companyId } });
  await db.userRole.create({ data: { companyId, userId: user.id, roleId: role.id } });
  await db.authSession.create({
    data: { userId: user.id, companyId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 600000) },
  });
  async function grant(module: string, action: string) {
    const perm = await db.permission.create({ data: { companyId, module, action } });
    await db.rolePermission.create({ data: { companyId, roleId: role.id, permissionId: perm.id } });
  }
  const req = async (
    path: string,
    method = "POST",
    body: unknown = {},
    status = 200,
    cookie: string = token,
  ) => {
    const r = await fetch("http://127.0.0.1:" + addr.port + "/api/" + path, {
      method,
      headers: { cookie: "smartbiz_session=" + cookie, "content-type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(body),
    });
    if (r.status !== status)
      throw Error(path + " expected " + status + " got " + r.status + " " + (await r.text()).slice(0, 250));
    return r;
  };
  const settings = "documents/settings/PO";
  await req(settings, "GET", {}, 401, "bad");
  await req(settings, "GET", {}, 403);
  for (const module of ["Purchase", "Sales"]) {
    for (const a of ["view", "create", "edit"]) await grant(module, a);
  }
  await grant("Settings", "view");
  await grant("DocumentTemplates", "manage");
  await req(settings, "PUT", { version: 0, numbering: { prefix: "X", padding: 4 } }, 403);
  await grant("DocumentSequences", "manage");
  const { config } = await (await req(settings, "GET")).json();
  const { prefix, padding, ...branding } = config;
  await req(settings, "PUT", { version: 0, branding: { ...branding, logo: "data:text/html,x" } }, 400);
  await req(settings, "PUT", {
    version: 0,
    branding: { ...branding, terms: "Payment within 30 days", footer: "Testing pagination" },
    numbering: { prefix, padding },
  });
  await req(settings, "PUT", { version: 0, branding }, 409);
  const seq = await Promise.all(
    Array.from({ length: 8 }, () => db.$transaction((tx) => allocate(tx, companyId, "PO", "2026-03-31"))),
  );
  assert.equal(new Set(seq).size, 8);
  assert(seq.every((n) => n.startsWith("PO/25-26/")));
  assert.equal(
    inWords(amounts(1, 1234567.89, 0).total, "INR"),
    "Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Eighty Nine Paise Only",
  );
  const unit = await db.unit.create({ data: { companyId, code: "PCS", name: "Pieces" } });
  const item = await db.item.create({
    data: {
      companyId,
      itemCode: "F100",
      name: "Valve <script>test</script>",
      unitId: unit.id,
      itemType: "RAW_MATERIAL",
    },
  });
  const lines = [{ itemId: item.id, quantity: 2, rate: 100, taxPercent: 18, discountPercent: 10 }];
  const po = await (
    await req(
      "purchases",
      "POST",
      { orderDate: "2026-04-01", status: "ORDERED", newSupplierName: "Test supplier", lines },
      201,
    )
  ).json();
  assert.equal(po.number, "PO/26-27/00001");
  const so = await (
    await req(
      "sales",
      "POST",
      { orderDate: "2026-04-01", status: "DRAFT", newCustomerName: "Test customer", lines },
      201,
    )
  ).json();
  assert.equal(so.number, "SO/26-27/00001");
  const path = "documents/PO/" + po.id + "/",
    sales = "documents/SO/" + so.id + "/";
  await req(path + "preview", "POST", {}, 403);
  await grant("Documents", "view");
  const other = await db.company.create({ data: { name: "Other company" } });
  const customer = await db.customer.create({ data: { companyId: other.id, name: "Private" } });
  const foreign = await db.salesOrder.create({
    data: {
      companyId: other.id,
      customerId: customer.id,
      orderNumber: "OTHER",
      orderDate: new Date(),
      status: "DRAFT",
    },
  });
  await req("documents/SO/" + foreign.id + "/preview", "POST", {}, 404);
  await req("overview/finance","GET",{},403);
  await req("overview/unknown","GET",{},403);
  for(const m of ["Inventory","Production","Expenses"])await grant(m,"view");
  const summaryFor=async(key:string)=>(await req("overview/"+key,"GET")).json();
  const salesSummary=await summaryFor("sales");
  assert.deepEqual(salesSummary.rows.map((r:any)=>r.id),[so.id]);
  assert.equal(salesSummary.amounts.length,0);
  assert.equal(salesSummary.trend.length,6);
  assert.equal(salesSummary.trend.reduce((n:number,b:any)=>n+b.value,0),0);
  assert.equal(salesSummary.attention[0].count,1);
  assert(!(await summaryFor("finance")).amounts.some((a:any)=>a.label==="Supplier outstanding"));
  assert.equal((await summaryFor("procurement")).rows[0].id,po.id);
  assert.equal((await summaryFor("inventory")).metrics[0].value,1);
  assert.equal((await summaryFor("production")).rows.length,0);
  const bomId=randomUUID();
  await db.$executeRaw`INSERT INTO bom_headers(id,company_id,product_item_id) VALUES(${bomId}::uuid,${companyId}::uuid,${item.id}::uuid)`;
  await db.$executeRaw`INSERT INTO production_orders(company_id,order_number,bom_id,product_item_id,planned_quantity,status,planned_end)
    VALUES(${companyId}::uuid,'PROD-01',${bomId}::uuid,${item.id}::uuid,5,'IN_PROGRESS',CURRENT_DATE-3)`;
  await db.$executeRaw`INSERT INTO production_materials(production_order_id,material_item_id,planned_quantity)
    SELECT id,${item.id}::uuid,2 FROM production_orders WHERE company_id=${companyId}::uuid`;
  await db.$executeRaw`INSERT INTO production_outputs(production_order_id,wastage_quantity)
    SELECT id,1 FROM production_orders WHERE company_id=${companyId}::uuid`;
  const production=await summaryFor("production");
  assert.equal(production.attention.find((a:any)=>a.label.includes("material issues")).count,1);
  assert.equal(production.attention.find((a:any)=>a.label.includes("wastage")).count,1);
  assert.equal(production.rows[0].title,"PROD-01");
  assert.equal(production.metrics.find((m:any)=>m.label==="Past planned end").value,1);
  assert.equal(production.metrics.find((m:any)=>m.label==="In progress").value,1);
  assert.equal((await summaryFor("finance")).rows.length,0);
  const preview = async (p: string) => (await (await req(p + "preview")).json()).html as string;
  assert((await preview(sales)).includes('class="mark">DRAFT'));
  const initial = await preview(path);
  assert(!initial.includes("<script>"));
  assert(initial.includes("212.40"));
  await req(path + "generate", "POST", {}, 403);
  await grant("Documents", "generate");
  await req(path + "generate");
  await req(path + "download", "POST", {}, 403);
  await req(path + "print", "POST", {}, 403);
  await grant("Documents", "download");
  await grant("Documents", "print");
  const bytes = async (p: string) => Buffer.from(await (await req(p)).arrayBuffer());
  const first = await bytes(path + "download");
  assert.equal(first.subarray(0, 5).toString(), "%PDF-");
  await db.company.update({ where: { id: companyId }, data: { name: "Updated company" } });
  await req(settings, "PUT", { version: 1, branding: { ...branding, layout: "Compact" } });
  await req(path + "generate");
  assert.equal(await preview(path), initial);
  assert.deepEqual(await bytes(path + "print"), first);
  await assert.rejects(db.$executeRaw`UPDATE generated_documents SET status='DRAFT'`);
  await assert.rejects(db.purchaseOrder.update({ where: { id: po.id }, data: { poNumber: "REUSED" } }));
  await db.salesOrderLine.createMany({
    data: Array.from({ length: 90 }, () => ({
      salesOrderId: so.id,
      itemId: item.id,
      quantity: 1,
      rate: 100,
      taxPercent: 18,
      lineTotal: 118,
    })),
  });
  const salesSettings = "documents/settings/SO";
  await req(salesSettings, "PUT", {
    version: 0,
    branding: { ...branding, layout: "Compact", orientation: "landscape" },
  });
  await req(sales + "generate");
  const large = await bytes(sales + "download");
  const pages = large.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length ?? 0;
  assert(pages > 1);
  assert((await db.auditLog.count({ where: { companyId, action: "documents.generate" } })) >= 3);
  const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
  try {
    const context = await browser.newContext({ viewport: { width: 840, height: 1200 } });
    const page = await context.newPage();
    page.setDefaultTimeout(5500);
    page.on("pageerror", (e) => console.error("UI:", e.message));
    const url = "http://127.0.0.1:" + addr.port;
    await page.context().addCookies([{ name: "smartbiz_session", value: token, url }]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(url);
    for(const [route,heading] of [["procurement","Recently created orders"],["sales/dashboard","Orders by status"],["inventory","Latest stock movements"],["production","Latest production orders"],["finance","Latest expenses"]]){
      await page.goto(url+"/"+route);
      await page.getByText(heading,{exact:true}).waitFor();
      await page.getByRole("button",{name:"Refresh",exact:true}).click();
      await page.getByText(heading,{exact:true}).waitFor();
    }
    await page.setViewportSize({width:390,height:850});
    await page.goto(url+"/production");
    await page.getByText("PROD-01",{exact:true}).waitFor();
    assert(await page.evaluate(()=>document.body.scrollWidth<=window.innerWidth));
    await page.setViewportSize({width:1440,height:900});
    await page.goto(url+"/items");
    await page.getByText("Screen unavailable").waitFor();
    await page.goto(url+"/purchases");
    await page.waitForURL("**/procurement/purchase-orders");
    await page.getByLabel("Collapse navigation").click();
    await page.getByLabel("Expand navigation").click();
    const search=page.getByLabel("Search SmartBiz modules");
    await search.fill("purchase-order");
    await search.press("ArrowDown");
    assert.equal(await page.evaluate(()=>document.activeElement?.id),"module-procurement");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(()=>document.activeElement?.textContent),"Purchase Orders");
    await search.fill("PO");
    await search.press("Enter");
    await page.waitForURL("**/procurement/purchase-orders");
    await page.getByText(po.number, { exact: true }).first().click();
    await page.getByRole("button",{name:"Documents",exact:true}).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Documents", exact: true }).click();
    await page.getByRole("button", { name: "Download PDF" }).waitFor();
    await page
      .frameLocator('iframe[title="A4 order preview"]')
      .getByText("Engineering Test Works", { exact: true })
      .first()
      .waitFor();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByLabel("Breadcrumbs").getByText("Purchase Orders").click();
    await page.waitForURL("**/procurement/purchase-orders");
    await page.goBack();
    await page.getByRole("button",{name:"Documents",exact:true}).waitFor();
    await page.getByRole("button",{name:"Settings and Administration"}).click();
    await page.getByRole("button",{name:"Document Templates & Numbering"}).click();
    await page.getByRole("button", { name: "Save settings" }).waitFor();
    await page.getByLabel("Saved order for preview").click();
    await page.getByRole("option", { name: po.number }).click();
    await page.getByRole("button", { name: "Preview template" }).click();
    await page
      .frameLocator('iframe[title="Template preview"]')
      .getByText("Updated company", { exact: true })
      .first()
      .waitFor();
    console.log("Edge smoke test: saved PO, preview, settings");
    await page.setViewportSize({ width: 840, height: 1200 });
    for(const width of [840,390]){
      await page.setViewportSize({width,height:900});
      await page.getByLabel("Open navigation").click();
      await search.fill("SO");
      await page.getByRole("button",{name:"Sales Orders",exact:true}).click();
      await page.waitForURL("**/sales/sales-orders");
      await page.getByLabel("Open navigation").waitFor();
    }
    await req("modules","GET",{},403);
    await req("modules/sales","PUT",{enabled:false,version:0},403);
    await db.role.update({where:{id:role.id},data:{name:"Company Admin",isSystem:true}});
    await req("modules/sales","PUT",{enabled:false,version:0},403);
    await grant("Settings","edit");
    await grant("Dashboard","view");
    const state=async()=>await (await req("modules","GET")).json();
    assert.equal((await state()).items.length,12);
    for(const key of ["masters","settings","unknown"])
      await req("modules/"+key,"PUT",{enabled:true,version:0},409);
    await req("modules/sales","PUT",{companyId:other.id,enabled:false,version:0},400);
    await req("modules/navigation","PUT",{compact:true,multi:false});
    assert.deepEqual((await (await req("auth/me","GET")).json()).navigation,{compact:true,multi:false});
    await req("modules/navigation","PUT",{compact:false,multi:true});
    await req("modules/sales","PUT",{enabled:false,version:0});
    await req("modules/sales","PUT",{enabled:true,version:0},409);
    await req("sales","GET",{},403);
    await req("overview/sales","GET",{},403);
    await req("modules/inventory","PUT",{enabled:false,version:0},409);
    await req("sales/"+so.id,"PUT",{},403);
    await req(sales+"preview","POST",{},403);
    await req("documents/settings/SO","GET",{},403);
    const summary=await (await req("dashboard/summary","GET")).json();
    assert.equal(summary.todaySales,null);
    assert(!summary.recentActivity.some((r:any)=>r.kind==="Sales order"));
    const archive=await (await req("modules/sales/history","GET")).json();
    assert.equal(archive.length,1);
    assert.equal(archive[0].orderNumber,so.number);
    assert.equal(await db.applicationSetting.count({where:{companyId:other.id,category:"modules"}}),0);
    await page.setViewportSize({width:1440,height:900});
    await page.goto(url+"/sales/sales-orders");
    await page.getByText("Screen unavailable").waitFor();
    await page.goto(url+"/settings/modules");
    await page.getByText("Activation history").waitFor();
    await page.getByText("Development roadmap").waitFor();
    assert(await page.getByRole("checkbox",{name:"Inventory",exact:true}).isDisabled());
    const otherTab=await context.newPage();
    await otherTab.setViewportSize({width:1440,height:900});
    await otherTab.goto(url+"/sales/sales-orders");
    await otherTab.getByText("Screen unavailable").waitFor();
    await page.getByRole("checkbox",{name:"Sales",exact:true}).click();
    await page.getByLabel("Reason for change (optional)").fill("Resume order processing");
    await page.getByRole("button",{name:"Confirm change"}).click();
    await page.getByText("Sales enabled by Test",{exact:false}).waitFor();
    await otherTab.getByLabel("Business modules").getByText("Sales",{exact:true}).waitFor();
    await otherTab.close();
    await page.getByText("Resume order processing").waitFor();
    assert.equal((await state()).history.length,2);
    assert.equal((await state()).history[0].version,2);
    await req("sales","GET");
    await req("modules/sales/history","GET",{},403);
    const old=process.env.SMARTBIZ_MODULE_ENTITLEMENTS;
    process.env.SMARTBIZ_MODULE_ENTITLEMENTS=JSON.stringify({[companyId]:["sales"]});
    try{
      await req("purchases","GET",{},403);
      await req("projects/dashboard","GET",{},403);
      await req("modules/procurement","PUT",{enabled:true,version:0},409);
      await req("modules/procurement/history","GET",{},403);
    }finally{
      if(old===undefined)delete process.env.SMARTBIZ_MODULE_ENTITLEMENTS;
      else process.env.SMARTBIZ_MODULE_ENTITLEMENTS=old;
    }
    await req("purchases","GET");
    await req("modules/sales","PUT",{enabled:false,version:2,reason:"x".repeat(251)},400);
    await req("modules/production","PUT",{enabled:false,version:0});
    await req("modules/inventory","PUT",{enabled:false,version:0});
    await req("modules/finance","PUT",{enabled:false,version:0});
    await req("modules/production","PUT",{enabled:true,version:1},409);
    assert.deepEqual((await state()).items.find((m:any)=>m.key==="production").blockedBy,["inventory"]);
    for(const key of ["inventory","production","finance"]){
      await req("overview/"+key,"GET",{},403);
      const rows=await (await req("modules/"+key+"/history","GET")).json();
      for(const row of rows)assert.deepEqual(Object.keys(row).sort(),["code","createdAt","status"]);
      if(key==="production")assert(rows.some((row:any)=>row.code==="PROD-01"));
      await req("modules/"+key,"PUT",{enabled:true,version:1});
      await req("modules/"+key+"/history","GET",{},403);
    }
    console.log("Module gates, admin UI, active sessions, audit, archives, tenant scope, stale versions and preferences passed");
    await req("masters/units","GET",{},403);
    await grant("Masters","view");
    const records=async(kind:string)=>(await (await req("masters/"+kind,"GET")).json()).records;
    const create=async(kind:string,body:unknown)=>(await (await req("masters/"+kind,"POST",body,201)).json()).id;
    await req("masters/units","POST",{name:"Boxes",code:"BOX",decimalPlaces:0},403);
    await grant("Masters","create");
    await req("masters/items/"+item.id+"/details","PUT",{},403);
    await grant("Masters","edit");
    await req("masters/customers/"+customer.id+"/details","GET",{},404);
    const detail=async(path:string)=>(await req("masters/"+path+"/details","GET")).json();
    const revise=async(path:string,version:string,body:object,status=200)=>{
      const result=await fetch(url+"/api/masters/"+path+"/details",{method:"PUT",
        headers:{cookie:"smartbiz_session="+token,"content-type":"application/json","If-Match":version},body:JSON.stringify(body)});
      assert.equal(result.status,status);
    };
    for(const kind of ["customers","suppliers"]){
      const partner=(await (await req(kind,"GET")).json())[0];
      const key=kind+"/"+partner.id;
      const current=await detail(key);
      const fields={...current.fields,contactPerson:"Test coordinator",email:"contact@example.com"};
      await revise(key,current.version,{...fields,openingBalance:42},400);
      await revise(key,current.version,fields);
      await revise(key,current.version,current.fields,409);
      assert.equal((await detail(key)).fields.email,fields.email);
      await req(kind,"POST",{name:partner.name.toUpperCase().replace(" ","   "),sites:[{siteCode:"HQ",siteName:"Main",siteType:"BOTH"}]},409);
    }
    await grant("Projects","configure");
    const categoryId=await create("categories",{name:"Castings"});
    await req("masters/categories","POST",{name:"castings"},409);
    const foreignCategory=await db.itemCategory.create({data:{companyId:other.id,name:"Private"}});
    assert.equal((await records("categories")).length,1);
    await req("items/"+item.id+"/category","PATCH",{categoryId:foreignCategory.id,previous:null},409);
    await req("items/"+item.id+"/category","PATCH",{categoryId,previous:null});
    await req("items/"+item.id+"/category","PATCH",{categoryId:null,previous:null},409);
    const editMaster=async(kind:string,row:any,fields:object,status=200)=>{
      const response=await fetch(url+"/api/masters/"+kind+"/"+row.id,{method:"PUT",headers:{cookie:"smartbiz_session="+token,"content-type":"application/json","If-Match":row.version},body:JSON.stringify(fields)});
      assert.equal(response.status,status);
    };
    const category=(await records("categories"))[0];
    await editMaster("categories",category,{name:"Machined parts"});
    await editMaster("categories",category,{name:"Old change"},409);
    const box={name:"Boxes",code:"BOX",decimalPlaces:0};
    await create("units",box);
    await req("masters/units","POST",{...box,code:"box"},409);
    await create("warehouses",{name:"Store A",location:"North",isDefault:false});
    const wh=await create("warehouses",{name:"Store B",location:"South",isDefault:true});
    assert.deepEqual((await records("warehouses")).filter((w:any)=>w.isDefault).map((w:any)=>w.id),[wh]);
    const part=await (await req("items","POST",{code:"B01",name:"Casting",unit:"BOX",stock:2,categoryId,type:"Raw Material"},201)).json();
    await req("items/"+part.id+"/category","PATCH",{categoryId:null,previous:categoryId});
    const balance=await db.$queryRawUnsafe<any[]>("SELECT quantity,warehouse_id FROM stock_balances WHERE company_id=$1::uuid AND item_id=$2::uuid",companyId,part.id);
    assert.equal(balance.length,1);
    assert.equal(balance[0].warehouse_id,wh);
    assert.equal(Number(balance[0].quantity),2);
    await editMaster("units",(await records("units")).find((u:any)=>u.code==="BOX"),{...box,decimalPlaces:2},409);
    await grant("Projects","view");
    await create("departments",{name:"Tooling"});
    const employee={code:"E01",name:"Operator",active:true,department:"Tooling",userId:user.id};
    const employeeId=await create("employees",employee);
    const config=await db.projectConfig.findFirstOrThrow({where:{companyId},orderBy:{version:"desc"}});
    const existing=config.data as {departments:string[]};
    await req("projects/configuration","PUT",{version:config.version,data:{...existing,departments:existing.departments.filter(d=>d!=="Tooling")}},409);
    await create("resources",{code:"R01",name:"Operator",resourceType:"Employee",employeeId,active:true});
    await editMaster("employees",(await records("employees"))[0],{...employee,active:false},409);
    await req("masters/resources","POST",{code:"R02",name:"Other",resourceType:"Employee",employeeId:randomUUID(),active:true},409);
    await create("tax-codes",{name:"Rate A",code:"T1",value:12,active:true});
    await create("payment-terms",{name:"Net 45",code:"N45",value:45,active:true});
    assert.equal((await (await req("purchases/options","GET")).json()).terms[0].value,45);
    assert.equal((await (await req("sales/options","GET")).json()).taxes[0].value,12);
    await page.goto(url+"/masters/categories");
    await page.getByRole("button",{name:"Add category",exact:true}).click();
    await page.getByRole("dialog").getByLabel("Name").fill("Packing materials");
    await page.getByRole("button",{name:"Save category"}).click();
    await page.getByText("Packing materials saved.").waitFor();
    await page.goto(url+"/masters/items");
    await page.getByText("Machined parts",{exact:true}).first().waitFor();
    await page.getByLabel("Search code, name, type, unit or category").fill("B01");
    await page.getByRole("button",{name:"Edit Casting",exact:true}).click();
    await page.getByLabel("Selling price").fill("123.4567");
    await page.getByRole("button",{name:"Save changes"}).click();
    await page.getByText("123.4567",{exact:true}).waitFor();
    await page.goto(url+"/sales/sales-orders/new");
    await page.waitForFunction(()=>document.querySelector<HTMLInputElement>('input[step="0.0001"]')?.value==="123.4567");
    for(const kind of ["employees","resources","warehouses","units","tax-codes","payment-terms","departments"]){
      await page.goto(url+"/masters/"+kind);
      await page.getByText(/of [0-9]+ records/).waitFor();
    }
    console.log("Master data permissions, links, concurrency, stock, presets and browser workflows passed");
    await req("procurement/export","GET",{},403);
    await grant("Purchase","export");
    const purchaseData=async()=>await (await req("procurement","GET")).json();
    const post=async(action:string,body:object,status=200,cookie=token)=>await (await req("procurement","POST",{action,key:randomUUID(),...body},status,cookie)).json();
    const today=(await purchaseData()).today;
    const pr=await post("request",{item:item.id,date:today,quantity:"5",reason:"Maintenance"});
    const decision={id:pr.id,decision:"Approved",reason:"Budget available"};
    await post("review",decision,403);
    await grant("Purchase","approve");
    for(const k of ["SupplierInvoices","SupplierPayments","PurchaseReceipts","PurchaseReturns"])await grant(k,"create");
    await grant("Inventory","create");
    await post("review",decision,403);
    const reviewer=await db.user.create({data:{companyId,fullName:"Reviewer",email:"review@example.invalid",passwordHash:"disabled"}});
    await db.userRole.create({data:{companyId,userId:reviewer.id,roleId:role.id}});
    const reviewerToken=randomUUID();
    await db.authSession.create({data:{companyId,userId:reviewer.id,tokenHash:sha256(reviewerToken),expiresAt:new Date(Date.now()+600000)}});
    assert(!(await summaryFor("procurement")).attention?.some((a:any)=>a.screen==="requisitions"));
    const reviewSummary=await (await req("overview/procurement","GET",{},200,reviewerToken)).json();
    assert.equal(reviewSummary.attention.find((a:any)=>a.screen==="requisitions").count,1);
    await post("review",decision,200,reviewerToken);
    const supplier=(await purchaseData()).suppliers[0].id;
    const outsider=await db.supplier.create({data:{companyId:other.id,name:"Restricted"}});
    await post("rfq",{id:pr.id,suppliers:[outsider.id]},400);
    const competitor=await db.supplier.create({data:{companyId,name:"Second supplier"}});
    await post("rfq",{id:pr.id,suppliers:[supplier,competitor.id]});
    const offers=(await purchaseData()).quotes;
    assert.equal(offers.length,2);
    await post("quote",{id:offers[0].id,reference:"Q0",rate:"10",tax:"18",date:today});
    const first=(await purchaseData()).quotes.find((q:any)=>q.id===offers[0].id);
    assert.equal(first.pending,1);
    await post("quote",{id:offers[1].id,reference:"Q1",rate:"11",tax:"18",date:"2099-01-01"});
    await post("award",{id:first.id,version:first.version},409);
    const compared=await purchaseData();
    const higher=compared.quotes.find((q:any)=>q.id===offers[1].id);
    assert.equal(Number(higher.premium),5.9);
    assert.equal(higher.late,true);
    assert.equal(higher.pending,0);
    assert.equal(compared.requests[0].reviewer,"Reviewer");
    const award={id:offers[0].id,key:randomUUID(),version:higher.version,reason:"Best delivered price"};
    const draft=await post("award",award);
    assert.equal((await post("award",award)).id,draft.id);
    assert.equal((await purchaseData()).requests[0].awardReason,award.reason);
    await post("award",{id:offers[1].id},409);
    const order=await db.purchaseOrder.findUniqueOrThrow({where:{id:draft.id},include:{lines:true}});
    assert.equal(order.status,"DRAFT");
    assert.equal(Number(order.lines[0].lineTotal),59);
    const open=(await purchaseData()).lines.find((l:any)=>l.po===po.id);
    const delivery={id:open.id,quantity:"2",warehouse:wh,key:randomUUID()};
    const [g,g2]=await Promise.all([post("receive",delivery),post("receive",delivery)]);
    assert.equal(g.id,g2.id);
    await post("receive",{...delivery,key:randomUUID()},409);
    await post("return",{id:g.id,quantity:"3",reason:"Damage"},409);
    await post("return",{id:g.id,quantity:"1",reason:"Damage"});
    assert.equal((await db.purchaseOrder.findUniqueOrThrow({where:{id:po.id}})).status,"PART_RECEIVED");
    const invoice={id:g.id,amount:"106.20",reference:"INV-01",date:today};
    await post("invoice",{...invoice,amount:"100"},409);
    const bill=await post("invoice",invoice);
    await post("invoice",invoice,409);
    await post("return",{id:g.id,quantity:"1",reason:"Invoiced"},409);
    assert.equal((await purchaseData()).invoices[0].bucket,"Due today");
    const payment={id:bill.id,amount:"60",reference:"PAY-1",expectedBalance:"106.20",key:randomUUID()};
    const paid=await post("pay",payment);
    assert.equal((await post("pay",payment)).id,paid.id);
    await post("pay",{id:bill.id,reference:"STALE",amount:"10",expectedBalance:"106.20"},409);
    const partial=await purchaseData();
    assert.equal(Number(partial.balances[0].dueToday),46.2);
    assert.equal(Number(partial.invoices[0].paid),60);
    assert.equal(partial.invoices[0].orderNumber,po.number);
    assert.equal(partial.payments.length,1);
    const outstanding=async(key:string)=>Number((await summaryFor(key)).amounts.find((a:any)=>a.label==="Supplier outstanding").amount);
    assert.equal(await outstanding("finance"),46.2);
    assert.equal(await outstanding("procurement"),46.2);
    await post("pay",{id:bill.id,amount:"60",reference:"PAY-2"},409);
    await post("pay",{id:bill.id,amount:"46.20",reference:"PAY-2"});
    assert.equal(Number((await purchaseData()).invoices[0].balance),0);
    assert.equal(await outstanding("finance"),0);
    assert.equal((await purchaseData()).invoices[0].bucket,"Paid");
    assert.equal(Number((await summaryFor("finance")).amounts.find((a:any)=>a.label==="Supplier payments this month").amount),106.2);
    const [totals]=await db.$queryRawUnsafe<any[]>("SELECT count(*)::int n,sum(quantity_delta) qty FROM inventory_transactions WHERE company_id=$1::uuid AND reference_type='GRN'",companyId);
    assert.equal(totals.n,2);assert.equal(Number(totals.qty),1);
    const excel=await req("procurement/export","GET");
    assert.equal(Buffer.from(await excel.arrayBuffer()).subarray(0,2).toString(),"PK");
    console.log("Procurement sourcing, duplicate keys, receipts, returns, invoice matching and payment balances passed");
    for(const [screen,heading] of [["requisitions","Maintenance / Required"],["rfqs","Issued RFQs"],["quotations","Selected / INR"],["comparison","Selected / INR"],["goods-receipts","General goods receipts"],["returns","Posted returns"],["invoices","INV-01"],["payments","PAY-2"],["purchase-reports","Supplier outstanding"]]){
      await page.goto(url+"/procurement/"+screen);
      await page.getByText(heading,{exact:false}).first().waitFor();
    }
    await page.goto(url+"/procurement/comparison");
    await page.getByText(/Best delivered price/).first().waitFor();
    await page.goto(url+"/procurement/invoices");
    await page.getByRole("combobox",{name:"Show records"}).click();
    await page.getByRole("option",{name:"Unpaid",exact:true}).click();
    await page.getByText("Supplier invoices (0)",{exact:true}).waitFor();
    await page.goto(url+"/procurement/requisitions");
    await page.getByRole("button",{name:"Submit requisition"}).click();
    await page.getByRole("combobox",{name:/Item/}).click();
    await page.getByRole("option",{name:/B01/}).click();
    await page.getByLabel("Quantity").fill("3");
    await page.getByLabel("Purpose").fill("Workshop supply");
    await page.getByRole("button",{name:"Confirm",exact:true}).click();
    await page.getByText(/Workshop supply/).waitFor();
    await req("modules/procurement","PUT",{enabled:false,version:0});
    await req("procurement","GET",{},403);
    await req("modules/procurement","PUT",{enabled:true,version:1});
    console.log("Procurement browser screens, submission and module access passed");
    const inv=async()=>await (await req("inventory","GET")).json();
    const move=async(action:string,body:object,status=200,cookie=token)=>
      (await req("inventory","POST",{action,key:randomUUID(),reason:"Inventory test",...body},status,cookie)).json();
    await req("inventory/export","GET",{},403);
    const loc={item:part.id,warehouse:wh},otherStore=(await records("warehouses")).find((w:any)=>w.id!==wh).id;
    const lot={lot:"B-123",expiry:"2099-04-01"};
    const incoming={...loc,quantity:"10",cost:"8.50",key:randomUUID(),tracking:lot};
    const [one,two]=await Promise.all([move("receipt",incoming),move("receipt",incoming)]);
    assert.equal(one.id,two.id);
    await move("receipt",{...incoming,quantity:"12"},409);
    await move("receipt",{...loc,quantity:"1",cost:"1",tracking:{lot:"OLD",expiry:"2000-01-01"}},400);
    await move("receipt",{...loc,quantity:"1",cost:"1",tracking:{lot:"B-123"}},409);
    await move("issue",{...loc,quantity:"3"},409);
    const hold=await move("reserve",{...loc,quantity:"8",tracking:lot});
    await move("transfer",{...loc,destination:otherStore,quantity:"3",tracking:lot},409);
    await move("issue",{...loc,quantity:"2",tracking:lot,parent:hold.id});
    await move("release",{parent:hold.id,quantity:"6"});
    await move("release",{parent:hold.id,quantity:"1"},409);
    await move("transfer",{...loc,destination:otherStore,quantity:"3",tracking:lot});
    const serial={serial:"S-101"};
    await move("receipt",{...loc,quantity:"1",cost:"9",tracking:serial});
    await move("receipt",{...loc,quantity:"1",cost:"9",tracking:serial},409);
    await move("transfer",{...loc,destination:otherStore,quantity:"1",tracking:serial});
    await move("issue",{...loc,quantity:"1",tracking:serial},409);
    await move("issue",{...loc,warehouse:otherStore,quantity:"1",tracking:serial});
    await move("issue",{...loc,quantity:"1.1"},400);
    const counted=await move("count",{...loc,quantity:"3",expected:"2"});
    await move("approve",{parent:counted.id},403);
    for(const action of ["approve","edit","export"])await grant("Inventory",action);
    await move("approve",{parent:counted.id},403);
    await move("approve",{parent:counted.id},200,reviewerToken);
    await move("approve",{parent:counted.id},409,reviewerToken);
    const adj=await move("adjust",{...loc,quantity:"1",expected:"3",direction:"decrease"});
    await move("issue",{...loc,quantity:"1"});
    await move("approve",{parent:adj.id},409,reviewerToken);
    await move("reject",{parent:adj.id},200,reviewerToken);
    await move("cost",{item:part.id,cost:"12.50",previous:"0"});
    const snap=await inv();
    assert.equal(Number(snap.valuation),125);
    const stockSummary=await summaryFor("inventory");
    assert.equal(Number(stockSummary.amounts[0].amount),Number(snap.valuation));
    assert.equal(snap.drift,0);
    assert.equal(snap.ledger.filter((r:any)=>r.serial==="S-101").length,4);
    assert.equal(snap.positions.filter((r:any)=>r.lot==="B-123").length,2);
    const foreignWh=await db.warehouse.create({data:{companyId:other.id,name:"Private warehouse"}});
    await move("transfer",{...loc,quantity:"1",destination:foreignWh.id},400);
    await move("transfer",{...loc,quantity:"1",destination:wh},400);
    const itemPath="items/"+part.id, beforeEdit=await detail(itemPath);
    await revise(itemPath,beforeEdit.version,{...beforeEdit.fields,stock:100},400);
    await revise(itemPath,beforeEdit.version,{...beforeEdit.fields,sellingPrice:"abc"},400);
    await revise(itemPath,beforeEdit.version,{...beforeEdit.fields,sellingPrice:"999999999999.0001"},400);
    await revise(itemPath,beforeEdit.version,{...beforeEdit.fields,minimumStock:"15"});
    assert.equal((await detail(itemPath)).fields.sellingPrice,"123.4567");
    assert.equal(Number((await inv()).reorder.find((r:any)=>r.item===part.id).shortfall),5);
    const again=await post("receive",{id:open.id,warehouse:wh,quantity:"1",tracking:{serial:"PO-007"}});
    await post("return",{id:again.id,quantity:"1",reason:"Defect"});
    assert.equal((await inv()).ledger.filter((r:any)=>r.serial==="PO-007").length,2);
    const stockFile=await req("inventory/export","GET");
    assert.equal(Buffer.from(await stockFile.arrayBuffer()).subarray(0,2).toString(),"PK");
    console.log("Inventory ledger, reservations, transfer rollback, tracking, count review, reorder, valuation, GRN trace and Excel passed");
    const repeated=await (await req("sales","POST",{orderDate:today,status:"DRAFT",newCustomerName:"TEST    customer",lines},201)).json();
    assert.equal(repeated.customer,"Test customer");
    assert.equal(await db.customer.count({where:{companyId}}),1);
    const reusedPO=await (await req("purchases","POST",{orderDate:today,status:"DRAFT",newSupplierName:"TEST   supplier",lines},201)).json();
    assert.equal(reusedPO.supplier,"Test supplier");
    for(const kind of ["suppliers","customers"]){
      const input={name:"New partner",sites:[{siteCode:"MAIN",siteName:"Main",siteType:"BOTH"}]};
      const partner=await (await req(kind,"POST",input,201)).json();
      assert.equal(partner.sites.length,1);
      await req(kind,"POST",{...input,name:"NEW    PARTNER"},409);
    }
    console.log("Partner reuse, contact edits, stale writes, sales price defaults and reorder settings passed");
    await page.setContent(initial);
    async function op(area:string,action:string,data:object,status=200){
      const request=randomUUID();
      await req("operations/"+area,"POST",{request,action,reference:request,...data},status);
      return request;
    }
    await req("operations/quality","GET",{},403);
    for(const name of ["Quality","Maintenance","Journals","SalesFulfillment"])await grant(name,"view");
    for(const name of ["Quality","Maintenance","Journals","SalesFulfillment","Production"])await grant(name,"create");
    const failed=await op("quality","Inspect",{item:item.id,stage:"Final",batch:"Lot 1",result:"Fail",description:"Leak"});
    const fix=await op("quality","Correct",{parent:failed,description:"Replace seal"});
    await op("quality","Verify",{parent:fix,description:"Checked"},403);
    const qaLot={lot:"QA-LOT",expiry:"2099-05-05"};
    const heldLot={...loc,...qaLot,stage:"Incoming",held:"3",result:"Fail",description:"Seal failure"};
    await move("receipt",{...loc,tracking:qaLot,quantity:"3",cost:"12.50"});
    await op("quality","Quarantine",{...heldLot,held:"4"},409);
    const qualityHold=await op("quality","Quarantine",heldLot);
    await req("modules/quality","PUT",{enabled:false,version:0},409);
    await move("issue",{...loc,tracking:qaLot,quantity:"1"},409);
    await move("reserve",{...loc,tracking:qaLot,quantity:"1"},409);
    const decide=async(parent:string,decision:string,status=200)=>{
      const request=randomUUID();
      await req("operations/quality","POST",{action:"Disposition",request,reference:request,parent,decision,description:"Reviewed"},status,reviewerToken);
    };
    await decide(qualityHold,"Release",403);
    await grant("Quality","approve");
    await op("quality","Disposition",{parent:qualityHold,decision:"Scrap",description:"Self"},403);
    await decide(qualityHold,"Release",409);
    const correction=await op("quality","Correct",{parent:qualityHold,rootCause:"Pressure",description:"Resealed",prevention:"Pressure check"});
    await decide(qualityHold,"Release",409);
    const verifyKey=randomUUID();
    await req("operations/quality","POST",{action:"Verify",parent:correction,description:"Retested",request:verifyKey,reference:verifyKey},200,reviewerToken);
    await decide(qualityHold,"Release");
    await decide(qualityHold,"Scrap",409);
    const passedLot=await op("quality","Quarantine",{...heldLot,result:"Pass",description:"Retested"});
    await decide(passedLot,"Scrap",409);
    await move("issue",{...loc,tracking:qaLot,quantity:"1"},409);
    await decide(passedLot,"Release");
    await move("issue",{...loc,tracking:qaLot,quantity:"1"});
    const rejectedLot=await op("quality","Quarantine",{...heldLot,held:"2"});
    await page.goto(url+"/quality/operations");
    await page.getByText("Nonconformance open",{exact:true}).waitFor({timeout:5000});
    await decide(rejectedLot,"Scrap");
    await move("issue",{...loc,tracking:qaLot,quantity:"1"},409);
    const [scrap]=await db.$queryRaw<{qty:string}[]>`SELECT quantity_delta::text qty FROM inventory_transactions WHERE reference_id=${rejectedLot}::uuid AND reference_type='QUALITY'`;
    assert.equal(Number(scrap.qty),-2);
    console.log("Quarantine availability, corrective action, independent review and scrap passed");
    const machine=await op("maintenance","Register",{equipment:"Lathe",location:"Shop"});
    const job=await op("maintenance","Schedule",{parent:machine,due:today,description:"Oil change"});
    await move("receipt",{...loc,quantity:"2",cost:"12.50"});
    await op("maintenance","Spare",{parent:job,...loc,quantity:"2"});
    await op("maintenance","Service",{parent:job,technician:"A",description:"Done"});
    await op("maintenance","Spare",{parent:job,...loc,quantity:"1"},409);
    await op("finance","Expense",{category:"Tools",credit:"Bank",creditClass:"Asset",date:today,description:"Drill",amount:"42.05"});
    const ledger=await (await req("operations/finance","GET")).json();
    assert.deepEqual(ledger.balances.map((b:any)=>Number(b.balance)),[-42.05,42.05]);
    const journal={date:today,debit:"Bank",debitClass:"Asset",credit:"Fees",creditClass:"Income",amount:"50",description:"Work"};
    await op("finance","Journal",{...journal,debitClass:"Liability"},409);
    await op("finance","Journal",journal);
    await move("receipt",{...loc,quantity:"6",cost:"12.50"});
    const plan=await op("production","Plan",{product:item.id,start:today,end:today,quantity:"4",routing:"Assemble",materials:[{item:part.id,quantity:"5"}]});
    const centre=await op("production","WorkCentre",{description:"Assembly",capacity:"60"});
    const step=await op("production","RouteStep",{parent:centre,description:"Fit",minutes:"30"});
    const card={parent:plan,step,due:today,operator:"Day shift"};
    const firstJob=await op("production","JobCard",card);
    const secondJob=await op("production","JobCard",card);
    await op("production","JobCard",card,409);
    const completion={parent:firstJob,actualMinutes:"25",description:"Checked"};
    await op("production","CompleteJob",completion,409);
    const mrp=async()=> (await (await req("operations/production","GET")).json()).requirements;
    assert((await mrp()).some((r:any)=>r.due===today && Number(r.needed)===5));
    await op("production","Release",{parent:plan});
    await op("production","JobCard",card,409);
    await op("production","CompleteJob",{...completion,parent:secondJob},409);
    await op("production","Issue",{parent:plan,warehouse:foreignWh.id},400);
    await op("production","Issue",{parent:plan,warehouse:wh});
    assert(!(await mrp()).some((r:any)=>r.due===today && Number(r.needed)===5));
    await op("production","Finish",{parent:plan,warehouse:wh,rejects:"0",waste:"0"},409);
    await op("production","CompleteJob",completion);
    await op("production","CompleteJob",completion,409);
    await op("production","CompleteJob",{...completion,parent:secondJob});
    console.log("Material planning, capacity, routing and job completion passed");
    await op("production","Finish",{parent:plan,warehouse:wh,rejects:"5",waste:"0"},400);
    await op("production","Finish",{parent:plan,warehouse:wh,processed:"1",rejects:"0",waste:"0"});
    const [partialBatch]=await db.$queryRaw<{status:string,qty:string}[]>`SELECT o.status,m.consumed_quantity::text qty FROM production_orders o JOIN production_materials m ON m.production_order_id=o.id WHERE o.id=${plan}::uuid`;
    assert.equal(partialBatch.status,"IN_PROGRESS");
    assert.equal(Number(partialBatch.qty),1.25);
    await op("production","Finish",{parent:plan,warehouse:wh,processed:"4",rejects:"0",waste:"0"},409);
    await op("production","Finish",{parent:plan,warehouse:wh,rejects:"1",waste:"1"});
    await op("production","Finish",{parent:plan,warehouse:wh,rejects:"0",waste:"0"},409);
    await db.applicationSetting.upsert({where:{companyId_category_key:{companyId,category:"production",key:"issuePolicy"}},create:{companyId,category:"production",key:"issuePolicy",value:"backflush"},update:{value:"backflush"}});
    const automatic=await op("production","Plan",{product:item.id,start:today,end:today,quantity:"1",routing:"Pack",materials:[{item:part.id,quantity:"1"}]});
    await op("production","Release",{parent:automatic});
    await op("production","Issue",{parent:automatic,warehouse:wh},409);
    await op("production","Finish",{parent:automatic,warehouse:wh,processed:"0.333",rejects:"0",waste:"0"});
    const [progress]=await db.$queryRaw<{issued:string}[]>`SELECT issued_quantity::text issued FROM production_materials WHERE production_order_id=${automatic}::uuid`;
    assert.equal(Number(progress.issued),0.333);
    const batchSummary=await (await req("operations/summary","GET")).json();
    assert.equal(batchSummary.rows.find((r:any)=>r.action==="Plan").open,1);
    await page.goto(url+"/production/operations");
    await page.getByRole("button",{name:"Finish",exact:true}).click();
    await page.getByRole("combobox",{name:/Source record/}).click();
    await page.getByRole("option").filter({hasText:automatic.toUpperCase()}).click();
    assert.equal(await page.getByLabel(/^Processed/).inputValue(),"0.667");
    await op("production","Finish",{parent:automatic,warehouse:wh,rejects:"0",waste:"0"});
    const posted=await db.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM inventory_transactions WHERE reference_id=${automatic}::uuid AND reference_type='PRODUCTION'`;
    assert.equal(posted[0].n,4);
    const replay={request:randomUUID(),reference:"QA-1",action:"Inspect",item:item.id,stage:"Incoming",batch:"B",result:"Pass",description:"Checked"};
    await Promise.all([req("operations/quality","POST",replay),req("operations/quality","POST",replay)]);
    await req("operations/quality","POST",{...replay,batch:"C"},409);
    const qa=await (await req("operations/quality","GET")).json();
    assert.equal(qa.events.filter((e:any)=>e.reference==="QA-1").length,1);
    const sale=await (await req("sales","POST",{orderDate:today,status:"ORDERED",newCustomerName:"Test customer",lines},201)).json();
    const saleLine=await db.salesOrderLine.findFirstOrThrow({where:{salesOrderId:sale.id}});
    const shipment=(quantity:string)=>({order:sale.id,warehouse:wh,lines:[{line:saleLine.id,quantity}]});
    const dispatch=await op("sales","Dispatch",shipment("0.667"));
    const openOrders=(await (await req("operations/sales","GET")).json()).orders;
    assert.equal(Number(openOrders.find((o:any)=>o.id===sale.id).lines[0].remaining),1.333);
    await page.goto(url+"/sales/operations");
    await page.getByRole("button",{name:"Dispatch",exact:true}).click();
    await page.getByRole("combobox",{name:/Confirmed sales order/}).click();
    await page.getByRole("option").filter({hasText:sale.number}).click();
    await page.getByText("Remaining 1.333",{exact:true}).waitFor({timeout:5000});
    await op("sales","Dispatch",shipment("1.334"),409);
    const secondShipment=await op("sales","Dispatch",{order:sale.id,warehouse:wh});
    const [split]=await db.$queryRaw<{total:string}[]>`SELECT sum((details->>'amount')::numeric)::text total FROM operating_events WHERE details->>'order'=${sale.id} AND action='Dispatch'`;
    assert.equal(Number(split.total),236);
    await op("sales","Dispatch",{order:sale.id,warehouse:wh},409);
    await op("sales","Return",{parent:dispatch,description:"Rejected"});
    await op("sales","Return",{parent:dispatch,description:"Rejected"},409);
    const returned=await db.$queryRaw<{qty:string}[]>`SELECT quantity_delta::text qty FROM inventory_transactions WHERE reference_id=${dispatch}::uuid AND transaction_type='SALES_RETURN'`;
    assert.equal(returned.length,1);
    assert.equal(Number(returned[0].qty),0.667);
    await op("sales","Return",{parent:secondShipment,description:"Rejected"});
    // Reproduce a pre-0008 dispatch snapshot with no line identifiers.
    const legacySale=await (await req("sales","POST",{orderDate:today,status:"ORDERED",newCustomerName:"Test customer",lines},201)).json();
    const legacy=JSON.stringify({order:legacySale.id,snapshot:JSON.stringify([{quantity:"2"}])});
    await db.$executeRaw`INSERT INTO operating_events(id,company_id,area,action,reference,request_hash,details,actor)
      VALUES(gen_random_uuid(),${companyId}::uuid,'sales','Dispatch','OLD',${sha256(legacy)},${legacy}::jsonb,${user.id}::uuid)`;
    await op("sales","Dispatch",{order:legacySale.id,warehouse:wh},409);
    const replacement=await (await req("sales","POST",{orderDate:today,status:"ORDERED",newCustomerName:"Test customer",lines},201)).json();
    const shipped=await op("sales","Dispatch",{order:replacement.id,warehouse:wh});
    const billing=await op("sales","Invoice",{parent:shipped});
    await op("sales","Collect",{parent:billing,amount:"9999"},409);
    await op("sales","Collect",{parent:billing,amount:"10"});
    const receivable=(await (await req("operations/sales","GET")).json()).receivables[0];
    assert.equal(Number(receivable.tax),36);
    assert.equal(Number(receivable.balance),226);
    await req("operations/sales/"+billing+"/pdf","GET",{},403);
    await grant("SalesFulfillment","export");
    for(const key of [billing,dispatch]){
      const file=await req("operations/sales/"+key+"/pdf","GET");
      assert.equal(Buffer.from(await file.arrayBuffer()).subarray(0,4).toString(),"%PDF");
    }
    for(const area of ["production","sales","quality","maintenance","finance"]){
      await page.goto(url+"/"+area+"/operations");
      await page.getByText(/^Activity/).last().waitFor({timeout:5000});
      if(area==="production"){
        await page.getByText(/60 \/ 60 min booked/).waitFor({timeout:5000});
        await page.getByRole("button",{name:"Job card",exact:true}).click();
        await page.getByRole("dialog").getByText(/Route step/).first().waitFor({timeout:5000});
        await page.keyboard.press("Escape");
      }
      if(area==="finance")await page.getByText(/Net 207\.95/).waitFor({timeout:5000});
      if(area==="maintenance"){
        await page.getByRole("button",{name:"Register",exact:true}).click();
        await page.getByLabel(/Unique reference/).fill("EQUIP-02");
        await page.getByLabel(/^Equipment/).fill("Lathe 2");
        await page.getByLabel(/^Location/).fill("Shop");
        await page.getByRole("button",{name:"Post register"}).click();
        await page.getByText("EQUIP-02",{exact:true}).waitFor({timeout:5000});
        await page.getByLabel("Through (UTC)").fill("2000-01-01");
        await page.getByText("No matching records.").waitFor({timeout:5000});
        await page.getByRole("button",{name:"Clear dates"}).click();
        await page.getByText("EQUIP-02",{exact:true}).waitFor({timeout:5000});
      }
    }
    const operationsTotals=await (await req("operations/summary","GET")).json();
    assert.equal(operationsTotals.rows.find((r:any)=>r.action==="Inspect").open,1);
    assert.equal(operationsTotals.rows.find((r:any)=>r.action==="Plan").open,0);
    assert.equal(Number(operationsTotals.rows.find((r:any)=>r.action==="Invoice").outstanding),226);
    await page.goto(url+"/reports/operations");
    await page.getByText("Outstanding 226.00 INR").waitFor({timeout:5000});
    const raw={lot:"RAW-17",expiry:"2099-01-01"},finished={lot:"OUT-17",serial:"UNIT-17"};
    await move("receipt",{...loc,tracking:raw,quantity:"1",cost:"12.50"});
    const trackedPlan=await op("production","Plan",{product:item.id,start:today,end:today,quantity:"1",routing:"Pack",materials:[{item:part.id,quantity:"1"}]});
    await op("production","Release",{parent:trackedPlan});
    const finish={parent:trackedPlan,warehouse:wh,rejects:"0",waste:"0",output:finished};
    await op("production","Finish",{...finish,picks:{[part.id]:{lot:raw.lot}}},409);
    await op("production","Finish",{...finish,picks:{[part.id]:raw}});
    const tracedSale=await (await req("sales","POST",{orderDate:today,status:"ORDERED",newCustomerName:"Trace buyer",lines},201)).json();
    const tracedLine=await db.salesOrderLine.findFirstOrThrow({where:{salesOrderId:tracedSale.id}});
    const sentUnit=await op("sales","Dispatch",{order:tracedSale.id,warehouse:wh,lines:[{line:tracedLine.id,quantity:"1"}],picks:{[tracedLine.id]:finished}});
    await op("sales","Return",{parent:sentUnit,description:"Unit returned"});
    const [returnedUnit]=await db.$queryRaw<{qty:string}[]>`SELECT available::text qty FROM inventory_positions WHERE company_id=${companyId}::uuid AND serial_code='UNIT-17'`;
    assert.equal(Number(returnedUnit.qty),1);
    console.log("Lot consumption, serialized output, shipment and return passed");
    const buyer=(await db.salesOrder.findUniqueOrThrow({where:{id:tracedSale.id},include:{customer:true}})).customer;
    const lead=await op("sales","Lead",{customer:buyer.name,description:"Trade enquiry",due:today});
    const quote=await op("sales","Quote",{customer:buyer.name,lead,description:"Sample",amount:"118",validUntil:"2099-01-01"});
    const convert={parent:quote,customerId:buyer.id,item:item.id,quantity:"1",rate:"100",taxPercent:"18"};
    await op("sales","ConvertQuote",convert);
    await op("sales","ConvertQuote",convert,409);
    await op("sales","CreditLimit",{customerId:buyer.id,limit:"1"});
    await op("sales","Dispatch",{order:tracedSale.id,warehouse:wh},409);
    await op("sales","CreditNote",{parent:billing,amount:"11.80",description:"Discount"});
    await op("sales","CreditNote",{parent:billing,amount:"220",description:"Over-credit"},409);
    const book=await (await req("operations/finance","GET")).json();
    assert.equal(Number(book.balances.find((b:any)=>b.account==="ERP RECEIVABLES").balance),214.2);
    const bank={collection:book.receipts[0].id,statementAmount:"10",date:today};
    await op("finance","BankMatch",{...bank,statementAmount:"12"},409);
    await op("finance","BankMatch",bank);
    await op("finance","BankMatch",bank,409);
    await op("finance","GstCheck",{month:today.slice(0,7),declared:"34.20"});
    await op("finance","CloseYear",{date:"2020-03-31"});
    await op("finance","Journal",{...journal,date:"2020-03-31"},409);
    await move("receipt",{...loc,quantity:"2",cost:"12.50"});
    const work=await op("production","JobWork",{...loc,supplier,quantity:"2",due:today,description:"Polishing"});
    await op("production","VendorUse",{parent:work,quantity:"1",description:"Consumed"});
    await op("production","VendorReturn",{parent:work,quantity:"2",description:"Excess"},409);
    await op("production","VendorReturn",{parent:work,quantity:"1",description:"Unused"});
    const cycle=await op("maintenance","Schedule",{parent:machine,interval:"7",due:today,description:"Weekly"});
    await op("maintenance","Service",{parent:cycle,downtime:"45",technician:"A",description:"Complete"});
    const serviceData=await (await req("operations/maintenance","GET")).json();
    assert(serviceData.events.some((e:any)=>e.action==="Schedule"&&e.details.interval==="7"&&e.details.due>today));
    console.log("CRM, credit, ledger, reconciliation, close, vendor stock and recurring service passed");
    for(const name of ["Payroll","Workflow","Branches"]){
      await req("operations/"+name.toLowerCase(),"GET",{},403);
      for(const action of ["view","create","approve"])await grant(name,action);
    }
    const dayEntry={employee:employeeId,date:"2023-01-02"};
    await op("payroll","Attendance",dayEntry);
    await op("payroll","Leave",{...dayEntry,paid:"Paid",description:"Conflict"},409);
    await op("payroll","Leave",{...dayEntry,date:"2023-01-03",paid:"Paid",description:"Annual leave"});
    const pay={employee:employeeId,month:"2023-01",dailyRate:"100",allowance:"15",deduction:"5"};
    await op("payroll","Payroll",pay);
    await op("payroll","Payroll",pay,409);
    await op("payroll","Attendance",{...dayEntry,date:"2023-01-04"},409);
    const payData=await (await req("operations/payroll","GET")).json();
    assert.equal(payData.events.find((r:any)=>r.action==="Payroll").details.net,"210.00");
    const finalUser=await db.user.create({data:{companyId,fullName:"Final approver",email:"final@example.invalid",passwordHash:"disabled"}});
    await db.userRole.create({data:{companyId,userId:finalUser.id,roleId:role.id}});
    const finalToken=randomUUID();
    await db.authSession.create({data:{companyId,userId:finalUser.id,tokenHash:sha256(finalToken),expiresAt:new Date(Date.now()+600000)}});
    const approval=await op("workflow","Request",{reviewer:reviewer.id,approver:finalUser.id,description:"New tooling",due:today});
    const decideStage=async(action:string,cookie:string,status:number)=>{
      const request=randomUUID();
      await req("operations/workflow","POST",{action,request,reference:request,parent:approval,description:"Reviewed"},status,cookie);
    };
    await decideStage("Approve",finalToken,409);
    await decideStage("Review",token,403);
    await decideStage("Review",reviewerToken,200);
    await decideStage("Approve",reviewerToken,403);
    await decideStage("Approve",finalToken,200);
    await decideStage("Reject",finalToken,409);
    const branchA=await op("branches","Branch",{warehouse:wh,description:"Plant"});
    const branchB=await op("branches","Branch",{warehouse:otherStore,description:"Depot"});
    const shipmentMove={...loc,quantity:"1",destination:otherStore};
    await move("transfer",shipmentMove,403);
    await move("transfer",{...shipmentMove,warehouse:wh.toUpperCase(),destination:otherStore.toUpperCase()},403);
    for(const parent of [branchA,branchB]) await op("branches","Access",{parent,member:user.id,access:"Grant"});
    await move("transfer",shipmentMove);
    await op("branches","Access",{parent:branchA,member:user.id,access:"Revoke"});
    await move("transfer",shipmentMove,403);
    const branchData=await (await req("operations/branches","GET")).json();
    assert(branchData.consolidated.some((r:any)=>r.code==="B01"&&Object.keys(r.locations).length===2));
    await page.setViewportSize({width:390,height:844});
    await page.goto(url+"/inventory/ledger");
    const scan=page.getByLabel("Scan or enter lot or serial");
    await scan.fill("RAW-17");
    await page.getByText(/Linked movements across warehouses/).waitFor({timeout:5000});
    await page.locator("strong").filter({hasText:"UNIT-17"}).first().waitFor({timeout:5000});
    await scan.fill("UNIT-17");
    await page.getByRole("combobox",{name:/Trace/}).click();
    await page.getByRole("option",{name:"Back to materials"}).click();
    await page.locator("strong").filter({hasText:"RAW-17"}).first().waitFor({timeout:5000});
    for(const path of ["settings/payroll","settings/workflow","inventory/branches"]){
      await page.goto(url+"/"+path);
      await page.getByText(/^Activity/).last().waitFor({timeout:8000});
    }
    await page.goto(url+"/finance/operations");
    await page.getByRole("button",{name:"Match bank receipt"}).click();
    await page.locator('input[type=file][accept=".ofx,.xml"]').setInputFiles({name:"test.ofx",mimeType:"application/xml",
      buffer:Buffer.from("<OFX><STMTTRN><TRNAMT>10.00</TRNAMT><DTPOSTED>20251002</DTPOSTED><FITID>BANK-26</FITID></STMTTRN></OFX>")});
    await page.getByRole("combobox",{name:/Statement credit/}).click();
    await page.getByRole("option").filter({hasText:"BANK-26"}).click();
    assert.equal(await page.getByLabel(/Unique reference/).inputValue(),"BANK-26");
    console.log("Payroll, two-stage approvals, transfer rights, consolidation, mobile routes and OFX passed");
    const timings:number[]=[];
    for(let batch=0;batch<5;batch++)await Promise.all(Array.from({length:6},async()=>{
      const start=performance.now();
      const summary=await (await req("operations/summary","GET")).json();
      assert(summary.indicators["Production yield"]);
      timings.push(performance.now()-start);
    }));
    console.log("30 fixture summary reads, concurrency 6, p95 ms",Math.ceil(timings.sort((a,b)=>a-b)[28]));
    console.log("Operations workflow, stock, balances, access and browser checks passed");
    await page.screenshot({ path: join(tmpdir(), "smartbiz-order-test.png") });
  } finally {
    await browser.close();
  }
  console.log(
    "Passed: auth, tenant isolation, role gates, settings, sequence race and rollover, PO/SO creation, escaping, totals, immutable archives, draft watermark, print/download and multi-page PDF:",
    pages,
    "pages",
  );
}
test()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e.message.slice(-550), e.stack?.split("\n").slice(-3));
    process.exit(1);
  });
