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
    start: "2027-01-01",
    end: "2027-02-01",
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
  if (process.env.PROJECT_BROWSER) {
    const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.setDefaultTimeout(6000);
      page.on("pageerror", (e) => console.error(e.message));
      await page.context().addCookies([{ name: "smartbiz_session", value: owner.token, url }]);
      await page.goto(url);
      await page.getByLabel("Open navigation").click();
      await page.getByText("Project Management", { exact: true }).last().click();
      await page.getByRole("button", { name: "New proposal", exact: true }).first().click();
      await page.getByLabel("Project name", { exact: true }).fill("Browser draft");
      await page.getByRole("button", { name: "Save draft", exact: true }).click();
      await page.getByText("Draft saved.", { exact: true }).waitFor();
      await page.getByRole("button", { name: "New proposal", exact: true }).count();
      await page.getByRole("tab", { name: "Project Master", exact: true }).click();
      await page.getByRole("button", { name: /PRJ\// }).first().click();
      await page.getByText("Activity history", { exact: true }).waitFor();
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
