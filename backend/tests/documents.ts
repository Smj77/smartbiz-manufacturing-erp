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
    const page = await browser.newPage({ viewport: { width: 840, height: 1200 } });
    page.setDefaultTimeout(5500);
    page.on("pageerror", (e) => console.error("UI:", e.message));
    const url = "http://127.0.0.1:" + addr.port;
    await page.context().addCookies([{ name: "smartbiz_session", value: token, url }]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(url);
    await page.getByLabel("Open navigation").click();
    await page.getByText("Purchases", { exact: true }).last().click();
    await page.getByText(po.number, { exact: true }).first().click();
    await page.getByRole("button", { name: "Documents", exact: true }).click();
    await page.getByRole("button", { name: "Download PDF" }).waitFor();
    await page
      .frameLocator('iframe[title="A4 order preview"]')
      .getByText("Engineering Test Works", { exact: true })
      .first()
      .waitFor();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByLabel("Open navigation").click();
    await page.getByText("Settings", { exact: true }).last().click();
    await page.getByRole("tab", { name: "Document Templates & Numbering" }).click();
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
    await page.setContent(initial);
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
