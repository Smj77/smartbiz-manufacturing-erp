import { PrismaClient } from "@prisma/client";
import { app } from "../src/server";
import { sha256 } from "../src/security";
import { randomUUID } from "crypto";
import assert from "node:assert/strict";
import Excel from "exceljs";
import express from "express";
import { chromium } from "playwright-core";
import { analyze, proposal } from "../src/projects/business";
assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/smartbiz_projects_test_\d+$/);
const db = new PrismaClient();
app.use(express.static("../frontend/dist"));
const server = app.listen(0, "127.0.0.1");
async function run() {
  if (!server.listening) await new Promise((r) => server.once("listening", r));
  const url = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  const [a, b] = await db.company.findMany();
  async function create(companyId: string, name: string, role: string) {
    const token = randomUUID();
    const u = await db.user.create({
      data: { companyId, email: name + "@example.invalid", fullName: name, passwordHash: "disabled" },
    });
    const r = await db.role.findFirstOrThrow({ where: { companyId, name: role } });
    await db.userRole.create({ data: { companyId, userId: u.id, roleId: r.id } });
    await db.authSession.create({
      data: { userId: u.id, companyId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 600000) },
    });
    const request = async (path: string, method = "GET", body?: unknown) =>
      fetch(url + "/api/projects" + path, {
        method,
        headers: {
          cookie: "smartbiz_session=" + token,
          "content-type": Buffer.isBuffer(body) ? "application/octet-stream" : "application/json",
        },
        body: Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body),
      });
    const call = async (path: string, method = "GET", data?: unknown, status = 200) => {
      const res = await request(path, method, data);
      if (res.status !== status)
        throw Error(
          path + " got " + res.status + " expected " + status + " " + (await res.text()).slice(0, 140),
        );
      return res.json();
    };
    return { id: u.id, role: r.id, call, request, token };
  }
  const owner = await create(a.id, "Owner", "Company Admin"),
    other = await create(b.id, "Other", "Company Admin"),
    ap = await create(a.id, "Reviewer", "Project Approver"),
    finance = await create(a.id, "Finance", "Project Finance Manager"),
    viewer = await create(a.id, "Viewer", "Project Viewer");
  const options = await owner.call("/options");
  const config = {
    ...options.data,
    rules: [{ type: "", department: "", min: "", max: "", roles: [ap.role, finance.role], separate: true }],
  };
  await owner.call("/configuration", "PUT", { version: 0, data: config });
  await ap.call("/configuration", "PUT", { version: 1, data: config }, 403);
  const data = {
    name: "Test investment",
    date: "2026-12-10",
    start: "2025-01-01",
    end: "2025-02-01",
    manager: owner.id,
    sponsor: finance.id,
    department: "Operations",
    type: "CAPEX",
    priority: "High",
    overview: "Overview",
    justification: "Test",
    scope: "Scope",
    objectives: "Objectives",
    deliverables: "Deliverables",
    technical: "Technical",
    commercial: "Commercial",
    lines: [{ category: "Equipment", description: "Pump", quantity: "1", unit: "EA", rate: "100" }],
    discount: "10",
    flows: ["110"],
    savings: "20",
  };
  const calc = analyze(proposal.parse(data));
  assert.equal(calc.npv, "0.00");
  assert.equal(calc.irr, "10.00%");
  assert.equal(calc.roi, "20.00%");
  assert.equal(analyze(proposal.parse({})).irr, "N/A");
  const drafts = await Promise.all([1, 2, 3].map(() => owner.call("/proposals", "POST", { data })));
  assert.equal(new Set(drafts.map((d) => d.number)).size, 3);
  const path = "/proposals/" + drafts[0].id,
    act = path + "/actions/";
  await viewer.call(path, "GET", undefined, 403);
  await other.call(path, "GET", undefined, 404);
  await owner.call(path + "/files?version=1&name=a.pdf", "POST", Buffer.from("invalid-file-content"), 400);
  await owner.call(path + "/files?version=1&name=a.pdf", "POST", Buffer.from("%PDF-1.4\nexample\n%%EOF"));
  await owner.call(act + "submit", "POST", { version: 2 });
  assert.equal((await ap.call("/notifications"))[0].id, drafts[0].id);
  await owner.call(act + "approve", "POST", { version: 3 }, 403);
  await ap.call(act + "return", "POST", { version: 3, comment: "Review" });
  await owner.call(path, "PUT", { version: 4, data: { ...data, name: "Revised investment" } });
  await owner.call(act + "submit", "POST", { version: 5 });
  await owner.call("/configuration", "PUT", { version: 1, data: { ...config, rules: [] } });
  await finance.call(act + "approve", "POST", { version: 6 }, 403);
  const race = await Promise.all([1, 2].map(() => ap.request(act + "approve", "POST", { version: 6 })));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  await finance.call(act + "approve", "POST", { version: 7 });
  const pdf = async () => Buffer.from(await (await owner.request(path + "/report?format=pdf")).arrayBuffer());
  const bytes = await pdf();
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  await db.company.update({ where: { id: a.id }, data: { name: "Company updated" } });
  assert.deepEqual(bytes, await pdf());
  assert((await owner.call(path + "/report?revision=1&format=html")).html.includes("Test investment"));
  const book = new Excel.Workbook();
  await book.xlsx.load(await (await owner.request(path + "/report?format=xlsx")).arrayBuffer());
  assert.equal(book.worksheets[0].getCell("B4").value, 100);
  const { projectId } = await owner.call(act + "convert", "POST", { version: 8 });
  await owner.call(act + "convert", "POST", { version: 8 }, 409);
  const master = "/master/" + projectId;
  await viewer.call(master, "GET", undefined, 404);
  await other.call(master, "GET", undefined, 404);
  await owner.call(master, "PATCH", { version: 1, status: "Active", reason: "Start", members: [viewer.id] });
  assert.equal((await viewer.call(master)).investment, undefined);
  await viewer.call(master, "PATCH", { version: 2, status: "Cancelled", reason: "denied" }, 403);
  const plan = master + "/plan";
  await other.call(plan, "GET", undefined, 404);
  await ap.call(plan, "GET", undefined, 404);
  await viewer.call(plan, "POST", { action: "task", version: 2, data: {} }, 403);
  const update = async (action: string, data: unknown, actor = owner, status = 200) => {
    const version = (await owner.call(plan)).version;
    await actor.call(plan, "POST", { action, data, version }, status);
    return owner.call(plan);
  };
  const root = { name: "Workshop", kind: "Phase", start: data.start, end: data.end };
  const parent = (await update("task", root)).tasks[0];
  const first = {
    name: "Design",
    start: data.start,
    end: "2025-01-05",
    parentId: parent.id,
    assignee: owner.id,
    weight: 3,
    estimate: "75",
  };
  const one = (await update("task", first)).tasks[1];
  await update("task", { ...root, id: parent.id, parentId: one.id }, owner, 400);
  await update("task", { ...first, name: "Bad date", predecessors: [one.id] }, owner, 400);
  const two = (
    await update("task", {
      ...first,
      name: "Build",
      weight: 1,
      start: "2025-01-06",
      end: "2025-01-10",
      predecessors: [one.id],
    })
  ).tasks[2];
  await update("task", { ...first, id: one.id, predecessors: [two.id] }, owner, 400);
  await update("progress", { id: parent.id, status: "Completed", progress: 100 }, owner, 400);
  await update(
    "progress",
    { id: two.id, status: "In Progress", actualStart: "2025-01-06", progress: 10 },
    owner,
    400,
  );
  const progress = await update("progress", {
    id: one.id,
    status: "Completed",
    actualStart: data.start,
    actualEnd: "2025-01-04",
    progress: 100,
  });
  assert.equal(progress.completion, 75);
  assert.equal((await owner.call("/dashboard")).progress[0].completion,progress.completion);
  assert.equal(progress.tasks[0].progress, 75);
  const ms = (
    await update("milestone", {
      name: "Drawing signoff",
      taskId: one.id,
      owner: owner.id,
      target: "2025-01-05",
      criteria: "Verified",
    })
  ).milestones[0];
  await update("complete", { id: ms.id, actual: "2025-01-05", evidence: "Reviewed" });
  await update("accept", { id: ms.id }, owner, 403);
  const actor = await create(a.id, "PlannerAdmin", "Project Administrator");
  await update("accept", { id: ms.id }, actor);
  await update("submit", { kind: "Schedule", reason: "Baseline" });
  await update("approve", { kind: "Schedule", reason: "OK" }, owner, 403);
  const state = await update("approve", { kind: "Schedule", reason: "Reviewed" }, actor);
  assert.equal(state.changed, false);
  const line = { category: "Equipment", period: "2025-01", quantity: "2", rate: "50", taskId: one.id };
  const submit = { kind: "Budget", reason: "Budget baseline", budget: { kind: "Budget", lines: [line] } };
  await update("submit", submit);
  await update("approve", { kind: "Budget", reason: "Denied" }, owner, 403);
  const decision = {
    version: (await owner.call(plan)).version,
    action: "approve",
    data: { kind: "Budget", reason: "Reviewed" },
  };
  const results = await Promise.all([1, 2].map(() => finance.request(plan, "POST", decision)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  await update(
    "submit",
    { ...submit, budget: { kind: "Transfer", lines: [{ ...line, rate: "30" }] } },
    owner,
    400,
  );
  await update("submit", {
    ...submit,
    budget: {
      kind: "Transfer",
      lines: [
        { ...line, rate: "30" },
        { ...line, rate: "20", category: "Contingency" },
      ],
    },
  });
  await update("approve", { kind: "Budget", reason: "Redistribute" }, finance);
  const liveVersion = (await owner.call(plan)).version;
  await owner.call(master, "PATCH", { version: liveVersion, status: "Completed", reason: "Early" }, 409);
  const revision = await update("task", {
    ...first,
    id: two.id,
    name: "Build",
    weight: 1,
    start: "2025-01-06",
    end: "2025-01-12",
    assignee: viewer.id,
    predecessors: [one.id],
  });
  await owner.call(
    master,
    "PATCH",
    { version: revision.version, members: [], reason: "Remove assigned user" },
    409,
  );
  await update("submit", { kind: "Schedule", reason: "Rescheduled" });
  await update("reject", { kind: "Schedule", reason: "Review dates" }, actor);
  const visible = await viewer.call(plan);
  assert(!visible.versions.some((v: { kind: string }) => v.kind === "Budget"));
  assert.equal(visible.tasks[1].estimate, undefined);
  await assert.rejects(db.planningVersion.deleteMany({ where: { projectId } }));
  for (const report of ["Budget", "Gantt", "Milestones", "Schedule"]) {
    const r = await owner.request(plan + "?report=" + report + "&format=xlsx");
    assert.equal(r.status, 200);
    await book.xlsx.load(await r.arrayBuffer());
    assert(book.getWorksheet(report));
  }
  const pdfPlan = await owner.request(plan + "?report=Gantt&format=pdf");
  assert.equal(
    Buffer.from(await pdfPlan.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
  console.log(
    "Phase 2 planning, baselines, transfers, approvals, dependencies, progress, evidence, reports and permissions passed.",
  );
  await owner.call("/dashboard");
  await owner.call("/master");
  await owner.call("/proposals");
  await assert.rejects(db.projectDecision.deleteMany({ where: { proposalId: drafts[0].id } }));
  await owner.call("/configuration", "PUT", { version: 2, data: config });
  const second = "/proposals/" + drafts[1].id + "/actions/";
  await owner.call(second + "submit", "POST", { version: 1 });
  await ap.call(second + "reject", "POST", { version: 2, comment: "Declined" });
  await owner.call(second + "convert", "POST", { version: 3 }, 409);
  const third = "/proposals/" + drafts[2].id + "/actions/";
  await owner.call(third + "submit", "POST", { version: 1 });
  await owner.call(third + "withdraw", "POST", { version: 2 });
  await ap.call(third + "approve", "POST", { version: 3 }, 404);
  await owner.call("/configuration", "PUT", {
    version: 3,
    data: { ...config, rules: [{ ...config.rules[0], roles: [owner.role] }] },
  });
  const noSelf = await owner.call("/proposals", "POST", { data });
  await owner.call("/proposals/" + noSelf.id + "/actions/submit", "POST", { version: 1 }, 400);
  assert((await owner.call("/dashboard")).groups[0]._count === 1);
  assert.equal((await owner.call("/proposals?q=Revised")).total, 1);
  await owner.call("/configuration", "PUT", { version: 4, data: config });
  console.log(
    "Passed project contracts: role gates, tenants, revisions, attachments, financial math, routing, competing decisions, immutable PDF, Excel, conversion, member controls and history.",
  );
  const cpath = master + "/costs";
  const companyId = a.id;
  for (const [module, actions] of Object.entries({
    Purchase: ["view", "create", "edit"],
    Inventory: ["view", "create"],
    Expenses: ["view","create", "approve"],
  })) {
    for (const action of actions) {
      const perm = await db.permission.create({ data: { companyId, module, action } });
      await db.rolePermission.create({ data: { companyId, roleId: owner.role, permissionId: perm.id } });
      if (module === "Expenses" && action === "approve")
        await db.rolePermission.create({ data: { companyId, roleId: finance.role, permissionId: perm.id } });
    }
  }
  const unit = await db.unit.create({ data: { companyId, code: "PCS", name: "Pieces" } });
  const item = await db.item.create({
    data: {
      companyId,
      itemCode: "V1",
      name: "Valve",
      itemType: "RAW_MATERIAL",
      unitId: unit.id,
      standardCost: 5,
    },
  });
  const warehouse = await db.warehouse.create({ data: { companyId, name: "Central" } });
  const callPo = async (method: string, payload?: unknown, suffix = "") =>
    fetch(url + "/api/purchases" + suffix, {
      method,
      headers: { cookie: "smartbiz_session=" + owner.token, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  const purchase = (policy: string, qty = "6") => ({
    requestKey: randomUUID(),
    orderDate: "2025-01-01",
    status: "ORDERED",
    newSupplierName: "Supply Works",
    warehouseId: warehouse.id,
    lines: [
      {
        itemId: item.id,
        quantity: +qty,
        rate: 5,
        taxPercent: 18,
        allocations: [
          { projectId, taskId: two.id, category: "Equipment", policy, tax: "Exclude", quantity: qty },
        ],
      },
    ],
  });
  const cost = (action: string, data: object, who = owner, status = 200) =>
    who.call(cpath, "POST", { action, description: "Fixture", key: randomUUID(), ...data }, status);
  const totals = async (actual: number, commitment: number) => {
    const view = await owner.call(cpath);
    assert.deepEqual(
      [+view.totals.actual, +view.totals.commitment, +view.totals.available],
      [actual, commitment, 100 - actual - commitment],
    );
    return view.rows;
  };
  await other.call(cpath, "GET", undefined, 404);
  await viewer.call(cpath, "GET", undefined, 403);
  const draft = purchase("Direct");
  draft.lines[0].quantity=8; // Six project units and two general units
  const created = await callPo("POST", { ...draft, status: "DRAFT" });
  assert.equal(created.status, 201, await created.clone().text());
  const poId = (await created.json()).id;
  const savedPo = await (await callPo("GET", undefined, "/" + poId)).json();
  await totals(0, 0);
  const confirmed = await callPo(
    "PUT",
    { ...draft, lines: [{ ...draft.lines[0], id: savedPo.lines[0].id }] },
    "/" + poId,
  );
  assert.equal(confirmed.status, 200, await confirmed.clone().text());
  const direct = (await totals(0, 30))[0];
  assert.equal(direct.purchaseLineId, savedPo.lines[0].id);
  const receipt = { parentId: direct.id, quantity: "2", key: randomUUID() };
  await cost("Receive", receipt);
  await cost("Receive", receipt);
  const grn = (await totals(10, 20))[0];
  await cost("Purchase return", { parentId: grn.id, quantity: "1", replacement: true });
  await totals(5, 25);
  const general=async(payload:object,status=200)=>{
    const result=await fetch(url+"/api/procurement",{method:"POST",headers:{cookie:"smartbiz_session="+owner.token,"Content-Type":"application/json"},
      body:JSON.stringify({...payload,key:randomUUID()})});
    assert.equal(result.status,status,await result.clone().text());
    return result.json();
  };
  const generalLine={action:"receive",id:direct.purchaseLineId,warehouse:warehouse.id};
  await general({...generalLine,quantity:"3"},409);
  const stockReceipt=await general({...generalLine,quantity:"2"});
  await totals(5,25);
  await cost("Cancel", { parentId: direct.id, quantity: "5" });
  assert.equal((await db.purchaseOrder.findUniqueOrThrow({where:{id:poId}})).status,"RECEIVED");
  await general({action:"return",id:stockReceipt.id,quantity:"2",reason:"Replace"});
  assert.equal((await db.purchaseOrder.findUniqueOrThrow({where:{id:poId}})).status,"PART_RECEIVED");
  await totals(5, 0);
  await cost("Receive", { parentId: direct.id, quantity: "1" }, owner, 409);
  const stockPo = await callPo("POST", purchase("Stock"));
  assert.equal(stockPo.status, 201);
  const stockRoot = (await totals(5, 30))[0];
  await cost("Receive", { parentId: stockRoot.id, quantity: "6" });
  const lot = (await totals(5, 30))[0];
  const free = { itemId: item.id, warehouseId: warehouse.id, category: "Equipment", quantity: "1" };
  await cost("Stock issue", free, owner, 409);
  await cost("Issue", { parentId: lot.id, quantity: "3" });
  const issue = (await totals(20, 15))[0];
  await cost("Material return", { parentId: issue.id, quantity: "2" });
  await totals(10, 25);
  await cost("Purchase return", { parentId: lot.id, quantity: "5" });
  await totals(10, 0);
  const expense = await cost("Request", { kind: "Expense", category: "Equipment", amount: "20" });
  const reviewCost = { id: expense.id, decision: "Approved", comment: "Confirmed" };
  await cost("Review", reviewCost, owner, 403);
  await cost("Review", reviewCost, finance);
  const overview=async(key:string)=>{
    const response=await fetch(url+"/api/overview/"+key,{headers:{cookie:"smartbiz_session="+owner.token}});
    assert.equal(response.status,200);
    return response.json();
  };
  assert.equal(Number((await overview("finance")).rows[0].amount),20);
  assert((await overview("inventory")).rows.length>0);
  assert((await owner.call("/dashboard")).budgets.length>0);
  const er = (await totals(30, 0))[0];
  await cost("Reverse", { parentId: er.id, quantity: "1" });
  assert.equal(Number((await overview("finance")).rows[0].amount),0);
  await totals(10, 0);
  const changeMode = async (budgetControl: string) => {
    const current = await owner.call("/options");
    await owner.call("/configuration", "PUT", {
      version: current.version,
      data: { ...current.data, budgetControl },
    });
  };
  await changeMode("Block");
  const competition = await Promise.all([1, 2].map(() => callPo("POST", purchase("Direct", "12"))));
  assert.deepEqual(competition.map((r) => r.status).sort(), [201, 409]);
  await totals(10, 60);
  await changeMode("Approval");
  assert.equal((await callPo("POST", purchase("Direct", "10"))).status, 409);
  const exception = await cost("Request", { kind: "Exception", category: "Equipment", amount: "130" });
  await cost("Review", { ...reviewCost, id: exception.id }, finance);
  assert.equal((await callPo("POST", purchase("Direct", "10"))).status, 201);
  await totals(10, 110);
  await owner.call(
    master,
    "PATCH",
    { version: (await owner.call(plan)).version, status: "Cancelled", reason: "Blocked" },
    409,
  );
  const adjustment = await cost("Request", { kind: "Adjustment", category: "Equipment", amount: "3" });
  await cost("Review", { ...reviewCost, id: adjustment.id }, finance);
  const posted = (await totals(13, 110))[0];
  await cost("Reverse", { parentId: posted.id, quantity: "1" });
  await totals(10, 110);
  const report = await owner.request(cpath + "?report=Commitments&format=xlsx");
  await book.xlsx.load(await report.arrayBuffer());
  assert.equal(book.worksheets[0].lastRow?.getCell(8).value, 110);
  const opening=await fetch(url+"/api/inventory",{method:"POST",headers:{cookie:"smartbiz_session="+owner.token,"Content-Type":"application/json"},
    body:JSON.stringify({key:randomUUID(),action:"receipt",item:item.id,warehouse:warehouse.id,quantity:"2",cost:"5",reason:"Additional stock"})});
  assert.equal(opening.status,200,await opening.text());
  await cost("Stock issue", free);
  const issued = (await totals(15, 110))[0];
  await cost("Material return", { parentId: issued.id, quantity: "1" });
  await totals(10, 110);
  await assert.rejects(db.projectCost.deleteMany({ where: { projectId } }));
  const ledgerExport = await owner.request(cpath + "?report=Ledger&format=xlsx");
  assert.equal(ledgerExport.status, 200);
  await book.xlsx.load(await ledgerExport.arrayBuffer());
  assert(book.getWorksheet("Ledger"));
  const costsPdf = await owner.request(cpath + "?report=Budget&format=pdf");
  assert.equal(
    Buffer.from(await costsPdf.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
  console.log(
    "Phase 3: PO, GRN, returns, stock reservation, issues, expense, reversal, concurrent budget enforcement, exception, PDF and Excel passed",
  );
  if (process.env.PROJECT_BROWSER) {
    const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.setDefaultTimeout(6000);
      page.on("pageerror", (e) => console.error(e.message));
      await page.context().addCookies([{ name: "smartbiz_session", value: owner.token, url }]);
      await page.goto(url);

      await page.getByRole("button",{name:"Project Management",exact:true}).click();
      await page.getByRole("button",{name:"Project Dashboard",exact:true}).click();
      await page.getByRole("button", { name: "New proposal", exact: true }).first().click();
      await page.getByLabel("Project name", { exact: true }).fill("Browser draft");
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await page.getByText("Draft saved.", { exact: true }).waitFor();
      await page.getByRole("button", { name: "New proposal", exact: true }).count();
      await page.getByRole("tab", { name: "Project Master", exact: true }).click();
      await page.getByRole("button", { name: /PRJ\// }).first().click();
      await page.getByText("Activity history", { exact: true }).waitFor();
      const tab = async (name: string) => page.getByRole("tab", { name, exact: true }).click();
      await tab("WBS");
      await page.getByText("T002 \u00b7 Design", { exact: true }).first().waitFor();
      await page.getByRole("button", { name: "Add task", exact: true }).click();
      await page.getByLabel("Task name", { exact: true }).fill("Assembly");
      await page.getByRole("button", { name: "Save task", exact: true }).click();
      await page.getByText("T004 \u00b7 Assembly", { exact: true }).waitFor();
      await tab("Gantt");
      await page.getByLabel("Design timeline").waitFor();
      await tab("Kanban");
      await page.getByText("T004 \u00b7 Assembly", { exact: true }).waitFor();
      await tab("Calendar");
      await page.getByLabel("Calendar month").waitFor();
      await tab("Milestones");
      await page.getByText("M001 \u00b7 Drawing signoff", { exact: true }).waitFor();
      await tab("Baselines");
      await page.getByText("Schedule changed", { exact: true }).waitFor();
      await tab("Budget");
      await page.getByText("Current budget", { exact: true }).waitFor();
      await tab("Costs");
      await page.getByText("Actual costs", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Month", exact: true }).click();
      await page.getByText(/Monthly commitment figures/).waitFor();
      await page.getByRole("button", { name: "New expense", exact: true }).click();
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await tab("Procurement");
      await page.getByRole("button", { name: "Receive", exact: true }).first().waitFor();
      await tab("Planning reports");
      await page.getByText("Current approved budget", { exact: true }).waitFor();
      console.log(
        "Edge: task creation, WBS, Gantt, Kanban, calendar, milestones, baseline variance, budgets and reports passed",
      );
      await page.getByRole("tab", { name: "Reports", exact: true }).click();
      await page.getByRole("button", { name: "Preview report", exact: true }).first().click();
      await page
        .frameLocator('iframe[title="A4 project report"]')
        .getByText("Management decisions")
        .waitFor();
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await page.getByRole("tab", { name: "Configuration", exact: true }).click();
      await page.getByText("Approval workflows", { exact: true }).waitFor();
      console.log("Edge navigation, wizard, project master, report preview and configuration passed");
    } finally {
      await browser.close();
    }
  }
}
run()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e.message.slice(-600), e.stack?.split("\n").slice(-3));
    process.exit(1);
  });
