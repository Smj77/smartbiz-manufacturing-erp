import {randomUUID} from "node:crypto";
import {inventoryReady,stock} from "./stockLedger";
import {operations,operationsReady} from "./operations";
import {inventory} from "./inventory";
import {procurement,procurementReady} from "./procurement";
import {masterDetails,findPartner,PartnerConflict} from "./masterDetails";
import {masters,presets,setDefault,workforceReady} from "./masters";
import {overview} from "./overview";
import {modules,applyPolicy,preferences,moduleRoutes} from "./modules";
import {assignment,checkDraft,allocatePurchase} from "./projects/ledger";
import {Problem} from "./projects/business";
import { projects } from "./projects/routes";
import { documents } from "./documents/routes";
import { allocate } from "./documents/config";
import { amounts } from "./documents/data";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { clearSessionCookie, hashPassword, newSessionToken, passwordPolicy, readCookie, sha256, sessionCookie, verifyPassword } from "./security";

dotenv.config();
console.log(`DATABASE_URL loaded: ${Boolean(process.env.DATABASE_URL)}`);

const app = express();
const prisma = new PrismaClient();
app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_ORIGIN?.split(",") ?? ["http://localhost:5173", "http://127.0.0.1:5173"], credentials: true }));
app.use(express.json({limit:"160kb"}));

type SmartBizAuth = { userId: string; companyId: string; sessionId: string; permissions: Set<string>; roleNames: string[]; archiveGrants:Set<string>; enabledModules:string[]; moduleAdmin:boolean };
declare global { namespace Express { interface Request { smartbizAuth?: SmartBizAuth } } }

const cookieSecure = process.env.NODE_ENV === "production";
const cookieName = "smartbiz_session";
const loginInput = z.object({ identifier: z.string().trim().min(3).max(160), password: z.string().min(1).max(200) });

const loadSession = async (req: express.Request) => {
  const token = readCookie(req.headers.cookie, cookieName);
  if (!token) return null;
  const session = await prisma.authSession.findFirst({
    where: { tokenHash: sha256(token), revokedAt: null, expiresAt: { gt: new Date() } },
    include: { user: { select: { id: true, companyId: true, isActive: true, roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } } } }
  });
  if (!session || !session.user.isActive || session.companyId !== session.user.companyId) return null;
  const assignedRoles = session.user.roles.map((assignment) => assignment.role).filter((role) => role.isActive && role.companyId === session.companyId);
  const permissions = new Set(assignedRoles.flatMap((role) => role.permissions.filter((entry) => entry.companyId === session.companyId).map((entry) => `${entry.permission.module}:${entry.permission.action}`)));
  const archiveGrants=new Set(permissions);
  const enabledModules=applyPolicy(permissions,await modules(prisma,session.companyId));
  const moduleAdmin=assignedRoles.some(r=>r.isSystem&&["Company Admin","Super Admin"].includes(r.name));
  return { session, auth: { archiveGrants,enabledModules,moduleAdmin,userId: session.user.id, companyId: session.companyId, sessionId: session.id, permissions, roleNames: assignedRoles.map((role) => role.name) } satisfies SmartBizAuth };
};

const requireAuth: express.RequestHandler = async (req, res, next) => {
  try {
    const loaded = await loadSession(req);
    if (!loaded) return res.status(401).json({ error: "Sign in to continue." });
    req.smartbizAuth = loaded.auth;
    next();
  } catch (error) { res.status(503).json({ error: errorMessage(error) }); }
};

const requirePermission = (module: string, action: string): express.RequestHandler => (req, res, next) => {
  const auth = req.smartbizAuth;
  if (!auth) return res.status(401).json({ error: "Sign in to continue." });
  if (!auth.permissions.has(`${module}:${action}`)) return res.status(403).json({ error: "You do not have permission to perform this action." });
  next();
};

const requireSettingsAdmin: express.RequestHandler = (req, res, next) => {
  if (!req.smartbizAuth) return res.status(401).json({ error: "Sign in to continue." });
  if (!req.smartbizAuth.moduleAdmin) {
    return res.status(403).json({ error: "Company administrator access is required." });
  }
  next();
};

const userPageInput = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20), search: z.string().trim().max(120).default("") });
const companySettingsInput = z.object({ name: z.string().trim().min(1).max(160), legalName: z.string().trim().max(200).optional(), gstin: z.string().trim().max(15).optional(), pan: z.string().trim().max(10).optional(), email: z.preprocess((v) => v === "" ? undefined : v, z.string().email().max(160).optional()), phone: z.string().trim().max(30).optional(), address: z.string().trim().max(2000).optional(), stateCode: z.string().trim().max(2).optional(), currencyCode: z.string().trim().length(3), financialYearStartMonth: z.number().int().min(1).max(12), dateFormat: z.enum(["DD-MM-YYYY", "DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"]), timeFormat: z.enum(["12h", "24h"]), timezone: z.string().trim().min(1).max(80) });
const userCreateInput = z.object({ fullName: z.string().trim().min(1).max(120), username: z.string().trim().min(3).max(60).regex(/^[a-zA-Z0-9._-]+$/), email: z.string().trim().email().max(160), password: z.string().min(12).max(200), roleIds: z.array(z.string().uuid()).min(1).max(20) });
const userUpdateInput = z.object({ fullName: z.string().trim().min(1).max(120), username: z.string().trim().min(3).max(60).regex(/^[a-zA-Z0-9._-]+$/), email: z.string().trim().email().max(160), isActive: z.boolean(), roleIds: z.array(z.string().uuid()).min(1).max(20) });
const customRoleInput = z.object({ name: z.string().trim().min(2).max(60), description: z.string().trim().max(240).optional(), permissionIds: z.array(z.string().uuid()).max(300) });
const preferencesInput = z.array(z.object({ key: z.enum(["lowStock", "purchase", "production", "sales", "approval"]), inAppEnabled: z.boolean(), emailEnabled: z.boolean() })).max(10);
const applicationSettingsInput = z.object({
  inventory: z.object({ allowNegativeStock: z.boolean(), defaultWarehouseId: z.string().uuid().or(z.literal("")), valuationMethod: z.enum(["weighted_average", "fifo", "standard_cost"]) }),
  purchase: z.object({ approvalRequired: z.boolean(), documentPrefix: z.string().trim().min(1).max(12), nextNumber: z.number().int().min(1), defaultPaymentTerms: z.string().trim().max(80) }),
  sales: z.object({ approvalRequired: z.boolean(), orderPrefix: z.string().trim().min(1).max(12), invoicePrefix: z.string().trim().min(1).max(12), nextNumber: z.number().int().min(1) }),
  production: z.object({ approvalRequired: z.boolean(), orderPrefix: z.string().trim().min(1).max(12), nextNumber: z.number().int().min(1), issuePolicy: z.enum(["manual", "backflush"]) }),
  general: z.object({ mandatoryFields: z.array(z.string().trim().min(1).max(60)).max(50) })
});

const getCurrentCompany = (req: express.Request) => prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });

const audit = async (auth: SmartBizAuth, action: string, entityType: string, entityId?: string, details?: Record<string, unknown>) => {
  await prisma.auditLog.create({ data: { companyId: auth.companyId, actorUserId: auth.userId, action, entityType, entityId, details: details as Prisma.InputJsonValue | undefined } });
};

app.post("/api/auth/login", async (req, res) => {
  const parsed = loginInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid username or email and password." });
  const identifier = parsed.data.identifier.toLowerCase();
  const identifierHash = sha256(identifier);
  try {
    const recentFailures = await prisma.loginHistory.count({ where: { identifierHash, succeeded: false, occurredAt: { gte: new Date(Date.now() - 15 * 60_000) } } });
    if (recentFailures >= 10) return res.status(429).json({ error: "Too many sign-in attempts. Try again later." });
    const users = await prisma.user.findMany({ where: { isActive: true, OR: [{ email: identifier }, { username: identifier }] }, take: 10, include: { company: { select: { name: true } } } });
    let matched: (typeof users)[number] | undefined;
    for (const user of users) if (await verifyPassword(parsed.data.password, user.passwordHash)) { matched = user; break; }
    if (!matched) {
      await prisma.loginHistory.create({ data: { identifierHash, succeeded: false } });
      return res.status(401).json({ error: "Sign-in failed. Check your details and try again." });
    }
    const token = newSessionToken();
    const expiresAt = new Date(Date.now() + 8 * 60 * 60_000);
    const created = await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: matched!.id }, data: { lastLoginAt: new Date() } });
      await tx.loginHistory.create({ data: { companyId: matched!.companyId, userId: matched!.id, identifierHash, succeeded: true } });
      return tx.authSession.create({ data: { companyId: matched!.companyId, userId: matched!.id, tokenHash: sha256(token), expiresAt } });
    });
    res.setHeader("Set-Cookie", sessionCookie(token, 8 * 60 * 60, cookieSecure));
    res.json({ user: { id: matched.id, fullName: matched.fullName, username: matched.username, email: matched.email, companyName: matched.company.name }, expiresAt: created.expiresAt });
  } catch (error) { res.status(503).json({ error: errorMessage(error) }); }
});

app.post("/api/auth/logout", async (req, res) => {
  const token = readCookie(req.headers.cookie, cookieName);
  if (token) await prisma.authSession.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
  res.setHeader("Set-Cookie", clearSessionCookie(cookieSecure));
  res.status(204).end();
});

app.get("/api/auth/me", requireAuth, async (req, res) => {
  try {
  res.set("Cache-Control","private, no-store");
  const auth = req.smartbizAuth!;
  const user = await prisma.user.findFirst({ where: { id: auth.userId, companyId: auth.companyId }, include: { company: { select: { name: true } } } });
  if (!user) return res.status(401).json({ error: "Session is no longer valid." });
  res.json({ user: { id: user.id, fullName: user.fullName, username: user.username, email: user.email, companyName: user.company.name }, roles: auth.roleNames.sort(), permissions: [...auth.permissions].sort(), operationsReady:await operationsReady(prisma),inventoryReady:auth.enabledModules.includes("inventory")&&await inventoryReady(prisma),procurementReady:auth.enabledModules.includes("procurement")&&await procurementReady(prisma),moduleAdmin:auth.moduleAdmin,workforce:auth.moduleAdmin&&await workforceReady(prisma),enabledModules:auth.enabledModules,navigation:await preferences(prisma,auth.companyId,auth.userId) });
  } catch {res.status(503).json({error:"Session profile unavailable."})}
});

app.use("/api", (req, res, next) => {
  if (req.path === "/health" || req.path.startsWith("/auth/")) return next();
  return requireAuth(req, res, next);
});

app.get("/api/overview/:module",overview(prisma));
app.use("/api/masters",masterDetails(prisma),masters(prisma));
app.use("/api/modules",moduleRoutes(prisma));
const requireModule=(key:string):express.RequestHandler=>(req,res,next)=>{
  if(!req.smartbizAuth?.enabledModules.includes(key))return res.status(403).json({error:"Module unavailable."});
  next();
};
app.use("/api/operations",operations(prisma));
app.use("/api/inventory",requireModule("inventory"),inventory(prisma));
app.use("/api/purchases",requireModule("procurement"));
app.use("/api/sales",requireModule("sales"));
app.use("/api/projects",requireModule("projects"),projects(prisma));
app.use("/api/documents", documents(prisma));

const itemTypes = {
  "Raw Material": "RAW_MATERIAL",
  "Finished Good": "FINISHED_GOOD",
  "Semi Finished": "SEMI_FINISHED",
  Consumable: "CONSUMABLE"
} as const;

const itemInput = z.object({
  categoryId:z.string().uuid().nullish(),
  code: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(160),
  type: z.enum(["Raw Material", "Finished Good", "Semi Finished", "Consumable"]),
  unit: z.string().trim().min(1).max(12),
  stock: z.number().finite().min(0).default(0),
  minimumStock: z.number().finite().min(0).default(0)
});

const optionalEmail = z.preprocess((value) => value === "" ? undefined : value, z.string().trim().email().max(160).optional());

const purchaseOrderInput = z.object({
 requestKey:z.string().uuid().optional(),
  poNumber: z.string().trim().max(40).optional(),
  orderDate: z.string().date(),
  status: z.enum(["DRAFT", "ORDERED"]),
  supplierId: z.string().uuid().optional(),
  newSupplierName: z.string().trim().min(1).max(160).optional(),
  supplierSiteId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  expectedDate: z.string().date().optional(),
  buyerName: z.string().trim().max(120).optional(),
  vendorReference: z.string().trim().max(80).optional(),
  currencyCode: z.string().trim().length(3).default("INR"),
  paymentTerms: z.string().trim().max(80).optional(),
  deliveryTerms: z.string().trim().max(80).optional(),
  shippingMethod: z.string().trim().max(80).optional(),
  shipToName: z.string().trim().max(160).optional(),
  shipToContact: z.string().trim().max(120).optional(),
  shipToPhone: z.string().trim().max(30).optional(),
  shipToAddress: z.string().trim().max(2000).optional(),
  shipToCity: z.string().trim().max(80).optional(),
  shipToState: z.string().trim().max(80).optional(),
  shipToPostalCode: z.string().trim().max(12).optional(),
  shipToCountry: z.string().trim().max(80).optional(),
  billToName: z.string().trim().max(160).optional(),
  billToGstin: z.string().trim().max(15).optional(),
  billToEmail: optionalEmail,
  billToAddress: z.string().trim().max(2000).optional(),
  billToCity: z.string().trim().max(80).optional(),
  billToState: z.string().trim().max(80).optional(),
  billToPostalCode: z.string().trim().max(12).optional(),
  billToCountry: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(2000).optional(),
  lines: z.array(z.object({
    id:z.string().uuid().optional(),allocations:assignment.array().max(10).optional(),
    itemId: z.string().uuid(),
    quantity: z.number().finite().positive().max(999999999999),
    rate: z.number().finite().min(0).max(999999999999),
    taxPercent: z.number().finite().min(0).max(100),
    discountPercent: z.number().finite().min(0).max(100).default(0),
    expectedDate: z.string().date().optional()
  })).min(1).max(100).refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length, "Each item can appear once per purchase order.")
}).refine((data) => Boolean(data.supplierId) !== Boolean(data.newSupplierName), "Select an existing supplier or enter a new supplier name.");

const salesOrderInput = z.object({
  orderNumber: z.string().trim().max(40).optional(),
  orderDate: z.string().date(),
  status: z.enum(["DRAFT", "ORDERED"]),
  customerId: z.string().uuid().optional(),
  newCustomerName: z.string().trim().min(1).max(160).optional(),
  notes: z.string().trim().max(2000).optional(),
  lines: z.array(z.object({
    itemId: z.string().uuid(),
    quantity: z.number().finite().positive().max(999999999999),
    rate: z.number().finite().min(0).max(999999999999),
    taxPercent: z.number().finite().min(0).max(100)
  })).min(1).max(100).refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length, "Each item can appear once per sales order.")
}).refine((data) => Boolean(data.customerId) !== Boolean(data.newCustomerName), "Select an existing customer or enter a new customer name.");

const siteInput = z.object({
  siteCode: z.string().trim().min(1).max(40),
  siteName: z.string().trim().min(1).max(120),
  siteType: z.enum(["PURCHASING", "PAYMENT", "BOTH"]),
  contactPerson: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(30).optional(),
  email: optionalEmail,
  gstin: z.string().trim().max(15).optional(),
  address: z.string().trim().max(2000).optional(),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  postalCode: z.string().trim().max(12).optional(),
  isPrimary: z.boolean().default(false)
});
const supplierInput = z.object({
  name: z.string().trim().min(1).max(160),
  contactPerson: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(30).optional(),
  email: optionalEmail,
  gstin: z.string().trim().max(15).optional(),
  address: z.string().trim().max(2000).optional(),
  openingBalance: z.number().finite().min(0).default(0),
  sites: z.array(siteInput).min(1).max(30).refine((sites) => new Set(sites.map((site) => site.siteCode.toLowerCase())).size === sites.length, "Site codes must be unique for a supplier.").refine((sites) => sites.filter((site) => site.isPrimary).length <= 1, "Only one site can be primary.")
});
const customerSiteInput = z.object({
  siteCode: z.string().trim().min(1).max(40),
  siteName: z.string().trim().min(1).max(120),
  siteType: z.enum(["SALES", "DELIVERY", "BILLING", "BOTH"]),
  contactPerson: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(30).optional(),
  email: optionalEmail,
  gstin: z.string().trim().max(15).optional(),
  address: z.string().trim().max(2000).optional(),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  postalCode: z.string().trim().max(12).optional(),
  isPrimary: z.boolean().default(false)
});
const customerInput = z.object({
  name: z.string().trim().min(1).max(160),
  contactPerson: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(30).optional(),
  email: optionalEmail,
  gstin: z.string().trim().max(15).optional(),
  address: z.string().trim().max(2000).optional(),
  openingBalance: z.number().finite().min(0).default(0),
  sites: z.array(customerSiteInput).min(1).max(30).refine((sites) => new Set(sites.map((site) => site.siteCode.toLowerCase())).size === sites.length, "Site codes must be unique for a customer.").refine((sites) => sites.filter((site) => site.isPrimary).length <= 1, "Only one site can be primary.")
});

function errorMessage(error: unknown) {
  if(error instanceof PartnerConflict)return error.message;
  const diagnostic = error && typeof error === "object" ? error as { name?: string; code?: string } : {};
  console.error("SmartBiz request failed:", diagnostic.name ?? "UnknownError", diagnostic.code ?? "no-code");
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return "An item with this code already exists for the company.";
  }
  if (error instanceof Prisma.PrismaClientInitializationError || error instanceof Prisma.PrismaClientKnownRequestError) {
    return "Could not access the database. Check backend/.env and confirm the SmartBiz schema has been applied.";
  }
  return "The request could not be completed.";
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "smartbiz-backend", version: "0.1.0" });
});

app.get("/api/dashboard/summary", requirePermission("Dashboard", "view"), async (req, res) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.json({ todaySales: 0, purchasesToday: 0, lowStockItems: 0, openProductionOrders: 0, recentActivity: [], asOf: new Date().toISOString() });

    const [sales, purchases, lowStock, production, recentSales, recentPurchases, recentProduction] = await Promise.all([
      prisma.$queryRaw<Array<{ total: Prisma.Decimal }>>`
        SELECT COALESCE(SUM(line.line_total), 0) AS total
        FROM sales_orders order_header
        LEFT JOIN sales_order_lines line ON line.sales_order_id = order_header.id
        WHERE order_header.company_id = ${company.id}::uuid
          AND order_header.status = 'ORDERED' AND order_header.order_date = CURRENT_DATE
      `,
      prisma.$queryRaw<Array<{ total: Prisma.Decimal }>>`
        SELECT COALESCE(SUM(line.line_total), 0) AS total
        FROM purchase_orders order_header
        LEFT JOIN purchase_order_lines line ON line.purchase_order_id = order_header.id
        WHERE order_header.company_id = ${company.id}::uuid
          AND order_header.status = 'ORDERED' AND order_header.order_date = CURRENT_DATE
      `,
      prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*) AS count
        FROM items i
        LEFT JOIN (
          SELECT item_id, SUM(quantity) AS quantity
          FROM stock_balances
          WHERE company_id = ${company.id}::uuid
          GROUP BY item_id
        ) stock ON stock.item_id = i.id
        WHERE i.company_id = ${company.id}::uuid AND i.is_active = TRUE
          AND i.minimum_stock > 0 AND COALESCE(stock.quantity, 0) <= i.minimum_stock
      `,
      prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*) AS count FROM production_orders
        WHERE company_id = ${company.id}::uuid AND status IN ('RELEASED', 'IN_PROGRESS')
      `,
      prisma.salesOrder.findMany({ where: { companyId: company.id }, include: { customer: { select: { name: true } }, lines: { select: { lineTotal: true } } }, orderBy: { createdAt: "desc" }, take: 5 }),
      prisma.purchaseOrder.findMany({ where: { companyId: company.id }, include: { supplier: { select: { name: true } }, lines: { select: { lineTotal: true } } }, orderBy: { createdAt: "desc" }, take: 5 }),
      prisma.$queryRaw<Array<{ id: string; order_number: string; status: string; created_at: Date }>>`
        SELECT id, order_number, status, created_at FROM production_orders
        WHERE company_id = ${company.id}::uuid
        ORDER BY created_at DESC LIMIT 5
      `
    ]);

    const grants=req.smartbizAuth!.permissions;
    const recentActivity = [
      ...(grants.has("Sales:view") ? recentSales : []).map((order) => ({ id: order.id, kind: "Sales order", number: order.orderNumber, party: order.customer.name, status: order.status, total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0), createdAt: order.createdAt })),
      ...(grants.has("Purchase:view") ? recentPurchases : []).map((order) => ({ id: order.id, kind: "Purchase order", number: order.poNumber, party: order.supplier.name, status: order.status, total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0), createdAt: order.createdAt })),
      ...(grants.has("Production:view") ? recentProduction : []).map((order) => ({ id: order.id, kind: "Production order", number: order.order_number, party: "", status: order.status, total: 0, createdAt: order.created_at }))
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 8);

    res.json({
      todaySales: grants.has("Sales:view") ? Number(sales[0]?.total ?? 0) : null,
      purchasesToday: grants.has("Purchase:view") ? Number(purchases[0]?.total ?? 0) : null,
      lowStockItems: grants.has("Masters:view") ? Number(lowStock[0]?.count ?? 0) : null,
      openProductionOrders: grants.has("Production:view") ? Number(production[0]?.count ?? 0) : null,
      recentActivity,
      asOf: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.get("/api/items/options", requirePermission("Masters", "view"), async (req, res) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    const units = company
      ? await prisma.unit.findMany({ where: { companyId: company.id }, orderBy: { code: "asc" }, select: { code: true, name: true } })
      : [];
    const categories=await prisma.itemCategory.findMany({where:{companyId:req.smartbizAuth!.companyId},orderBy:{name:"asc"},select:{id:true,name:true}});
    res.json({ companyName: company?.name ?? null, units,categories });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.get("/api/items", requirePermission("Masters", "view"), async (req, res) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.json([]);
    const rows = await prisma.item.findMany({
      where: { companyId: company.id, isActive: true },
      include: { unit: true,category:true },
      orderBy: { name: "asc" }
    });
    const balances = await prisma.$queryRaw<Array<{ item_id: string; stock: Prisma.Decimal }>>`
      SELECT item_id, COALESCE(SUM(quantity), 0) AS stock
      FROM stock_balances
      WHERE company_id = ${company.id}::uuid
      GROUP BY item_id
    `;
    const stockByItem = new Map(balances.map((balance) => [balance.item_id, Number(balance.stock)]));
    res.json(rows.map((item) => ({
      id: item.id,
      code: item.itemCode,
      name: item.name,
      type: Object.entries(itemTypes).find(([, value]) => value === item.itemType)?.[0] ?? item.itemType,
      categoryId:item.category?.companyId===company.id?item.category.id:null,
      unit: item.unit.code,
      sellingPrice:item.sellingPrice.toString(),
      stock: stockByItem.get(item.id) ?? 0,
      minimumStock: Number(item.minimumStock)
    })));
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.patch("/api/items/:id/category",requirePermission("Masters","view"),requirePermission("Masters","edit"),async(req,res)=>{
  const {companyId,userId}=req.smartbizAuth!;
  const body=z.object({categoryId:z.string().uuid().nullable(),previous:z.string().uuid().nullable()}).strict().safeParse(req.body);
  const key=z.string().uuid().safeParse(req.params.id);
  if(!body.success||!key.success)return res.status(400).json({error:"Check the item and category."});
  try{
    const {categoryId,previous}=body.data,id=key.data;
    const updated=await prisma.$transaction(async tx=>{
      if(categoryId&&!await tx.itemCategory.findFirst({where:{id:categoryId,companyId}}))return false;
      const result=await tx.item.updateMany({where:{id,companyId,isActive:true,categoryId:previous},data:{categoryId}});
      if(!result.count)return false;
      await tx.auditLog.create({data:{companyId,actorUserId:userId,entityType:"Item",entityId:id,action:"item.category",details:{previous,categoryId}}});
      return true;
    });
    if(!updated)return res.status(409).json({error:"Item or category unavailable. Refresh and try again."});
    res.json({categoryId});
  }catch{res.status(503).json({error:"Could not assign the category."})}
});

app.post("/api/items", requirePermission("Masters", "create"), async (req, res) => {
  const parsed = itemInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid item code, name, type, unit, and non-negative stock values." });

  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.status(409).json({ error: "Create a company and its units in the database before adding items." });
    const unit = await prisma.unit.findUnique({ where: { companyId_code: { companyId: company.id, code: parsed.data.unit } } });
    if (!unit) return res.status(400).json({ error: "Choose a unit configured for this company." });

    if(parsed.data.categoryId&&!await prisma.itemCategory.findFirst({where:{id:parsed.data.categoryId,companyId:company.id}}))return res.status(400).json({error:"Select a company category."});
    const item = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM companies WHERE id=${company.id}::uuid FOR UPDATE`;
      const created = await tx.item.create({
        data: {
          companyId: company.id,
          categoryId:parsed.data.categoryId,
          unitId: unit.id,
          itemCode: parsed.data.code,
          name: parsed.data.name,
          itemType: itemTypes[parsed.data.type],
          minimumStock: parsed.data.minimumStock
        },
        include: { unit: true }
      });

      if (parsed.data.stock > 0) {
        const warehouses = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM warehouses WHERE company_id = ${company.id}::uuid
          ORDER BY is_default DESC, name ASC LIMIT 1
        `;
        if (!warehouses[0]) throw new Error("A warehouse is required to record opening stock.");
        const warehouseId = warehouses[0].id;
        await stock(tx,req.smartbizAuth!,null,created.id,warehouseId,new Prisma.Decimal(parsed.data.stock),created.standardCost,
          "STOCK_ADJUSTMENT",randomUUID(),false,"OPENING_BALANCE");
      }
      return created;
    });

    res.status(201).json({
      id: item.id,
      code: item.itemCode,
      name: item.name,
      type: parsed.data.type,
      unit: item.unit.code,
      stock: parsed.data.stock,
      minimumStock: Number(item.minimumStock)
    });
  } catch (error) {
    const message = error instanceof Error && error.message === "A warehouse is required to record opening stock."
      ? error.message
      : errorMessage(error);
    res.status(400).json({ error: message });
  }
});

app.get("/api/purchases/options", requirePermission("Purchase", "view"), async (req, res) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.json({ companyName: null, suppliers: [], warehouses: [], items: [] });
    const [suppliers, warehouses, items] = await Promise.all([
      prisma.supplier.findMany({ where: { companyId: company.id, isActive: true }, orderBy: { name: "asc" }, include: { sites: { where: { isActive: true }, orderBy: [{ isPrimary: "desc" }, { siteName: "asc" }], select: { id: true, siteCode: true, siteName: true, isPrimary: true } } } }),
      prisma.warehouse.findMany({ where: { companyId: company.id }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true, location: true, isDefault: true } }),
      prisma.item.findMany({ where: { companyId: company.id, isActive: true }, include: { unit: true }, orderBy: { name: "asc" } })
    ]);
    res.json({
      companyName: company.name,
      companyAddress: company.address ?? "",
      companyGstin: company.gstin ?? "",
      suppliers: suppliers.map((supplier) => ({ id: supplier.id, name: supplier.name, sites: supplier.sites })),
      warehouses,
      taxes:(await presets(prisma,company.id,"tax-codes")).filter(v=>v.active),
      terms:(await presets(prisma,company.id,"payment-terms")).filter(v=>v.active),
      items: items.map((item) => ({ id: item.id, code: item.itemCode, name: item.name, unit: item.unit.code }))
    });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.get("/api/purchases", requirePermission("Purchase", "view"), async (req, res) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.json([]);
    const orders = await prisma.purchaseOrder.findMany({
      where: { companyId: company.id },
      include: { supplier: true, lines: { include: { item: true } } },
      orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }]
    });
    res.json(orders.map((order) => ({
      id: order.id,
      number: order.poNumber,
      supplier: order.supplier.name,
      date: order.orderDate.toISOString().slice(0, 10),
      currencyCode: order.currencyCode.trim(),
      status: order.status,
      lineCount: order.lines.length,
      total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0)
    })));
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.get("/api/purchases/:id", requirePermission("Purchase", "view"), async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid purchase order id." });
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.status(404).json({ error: "Purchase order not found." });
    const order = await prisma.purchaseOrder.findFirst({
      where: { id: id.data, companyId: company.id },
      include: { supplier: true, supplierSite: true, warehouse: true, lines: { include: { item: { include: { unit: true } } } } }
    });
    if (!order) return res.status(404).json({ error: "Purchase order not found." });
    const splits=await prisma.projectPurchaseSplit.findMany({where:{companyId:company.id,lineId:{in:order.lines.map(l=>l.id)}}});
    const allowed=req.smartbizAuth!.permissions;
    const allowedProjects=splits.length&&allowed.has("Projects:view")&&allowed.has("Projects:finance")&&allowed.has("ProjectCosts:view")?await prisma.project.findMany({where:{companyId:company.id,...allowed.has("Projects:all")?{}:{members:{some:{userId:req.smartbizAuth!.userId}}}},select:{id:true}}):[];
    function coding(id:string){const stored=splits.find(s=>s.lineId===id);if(!stored)return {};const allocations=assignment.array().parse(stored.allocations);return allocations.every(x=>allowedProjects.some(p=>p.id===x.projectId))?{allocations}:{restricted:true}}
    res.json({
      id: order.id,
      number: order.poNumber,
      supplierId: order.supplierId,
      supplierSiteId: order.supplierSiteId ?? "",
      supplier: order.supplier.name,
      date: order.orderDate.toISOString().slice(0, 10),
      expectedDate: order.expectedDate?.toISOString().slice(0, 10) ?? "",
      status: order.status,
      buyerName: order.buyerName ?? "",
      vendorReference: order.vendorReference ?? "",
      currencyCode: order.currencyCode.trim(),
      paymentTerms: order.paymentTerms ?? "",
      deliveryTerms: order.deliveryTerms ?? "",
      shippingMethod: order.shippingMethod ?? "",
      shipToName: order.shipToName ?? "",
      shipToContact: order.shipToContact ?? "",
      shipToPhone: order.shipToPhone ?? "",
      shipToAddress: order.shipToAddress ?? "",
      shipToCity: order.shipToCity ?? "",
      shipToState: order.shipToState ?? "",
      shipToPostalCode: order.shipToPostalCode ?? "",
      shipToCountry: order.shipToCountry ?? "",
      billToName: order.billToName ?? "",
      billToGstin: order.billToGstin ?? "",
      billToEmail: order.billToEmail ?? "",
      billToAddress: order.billToAddress ?? "",
      billToCity: order.billToCity ?? "",
      billToState: order.billToState ?? "",
      billToPostalCode: order.billToPostalCode ?? "",
      billToCountry: order.billToCountry ?? "",
      warehouseId: order.warehouseId ?? "",
      warehouseName: order.warehouse?.name ?? "",
      supplierSiteName: order.supplierSite?.siteName ?? "",
      notes: order.notes ?? "",
      lines: order.lines.map((line) => ({ id:line.id,...coding(line.id), itemId: line.itemId, code: line.item.itemCode, name: line.item.name, unit: line.item.unit.code, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), discountPercent: Number(line.discountPercent), expectedDate: line.expectedDate?.toISOString().slice(0, 10) ?? "", total: Number(line.lineTotal) })),
      total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0)
    });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

async function createPO(tx:Prisma.TransactionClient,auth:SmartBizAuth,data:z.infer<typeof purchaseOrderInput>){
  const company={id:auth.companyId};
      let supplierId = data.supplierId;
      if (supplierId) {
        const supplier = await tx.supplier.findFirst({ where: { id: supplierId, companyId: company.id, isActive: true }, select: { id: true } });
        if (!supplier) throw new Error("Select an active supplier for this company.");
      } else {
        const supplierName = data.newSupplierName!;
        const existing = await findPartner(tx,company.id,"supplier",supplierName);
        const supplier = existing ?? await tx.supplier.create({ data: { companyId: company.id, name: supplierName }, select: { id: true } });
        supplierId = supplier.id;
      }

      if (data.supplierSiteId) {
        const site = await tx.supplierSite.findFirst({ where: { id: data.supplierSiteId, supplierId, companyId: company.id, isActive: true }, select: { id: true } });
        if (!site) throw new Error("Select an active site belonging to the chosen supplier.");
      }
      if (data.warehouseId) {
        const warehouse = await tx.warehouse.findFirst({ where: { id: data.warehouseId, companyId: company.id }, select: { id: true } });
        if (!warehouse) throw new Error("Select a warehouse belonging to this company.");
      }

      const saved=await tx.purchaseOrder.create({
        data: {
          companyId: company.id,
          supplierId,
          supplierSiteId: data.supplierSiteId || null,
          warehouseId: data.warehouseId || null,
          poNumber: await allocate(tx,company.id,"PO",data.orderDate),
          orderDate: new Date(`${data.orderDate}T00:00:00.000Z`),
          expectedDate: data.expectedDate ? new Date(`${data.expectedDate}T00:00:00.000Z`) : null,
          status: data.status,
          buyerName: data.buyerName || null,
          vendorReference: data.vendorReference || null,
          currencyCode: data.currencyCode.toUpperCase(),
          paymentTerms: data.paymentTerms || null,
          deliveryTerms: data.deliveryTerms || null,
          shippingMethod: data.shippingMethod || null,
          shipToName: data.shipToName || null,
          shipToContact: data.shipToContact || null,
          shipToPhone: data.shipToPhone || null,
          shipToAddress: data.shipToAddress || null,
          shipToCity: data.shipToCity || null,
          shipToState: data.shipToState || null,
          shipToPostalCode: data.shipToPostalCode || null,
          shipToCountry: data.shipToCountry || null,
          billToName: data.billToName || null,
          billToGstin: data.billToGstin || null,
          billToEmail: data.billToEmail || null,
          billToAddress: data.billToAddress || null,
          billToCity: data.billToCity || null,
          billToState: data.billToState || null,
          billToPostalCode: data.billToPostalCode || null,
          billToCountry: data.billToCountry || null,
          notes: data.notes || null,
          lines: {
            create: data.lines.map((line) => ({
              itemId: line.itemId,
              quantity: line.quantity,
              rate: line.rate,
              taxPercent: line.taxPercent,
              discountPercent: line.discountPercent,
              expectedDate: line.expectedDate ? new Date(`${line.expectedDate}T00:00:00.000Z`) : null,
              lineTotal: amounts(line.quantity, line.rate, line.taxPercent, line.discountPercent).total
            }))
          }
        },
        include: { supplier: true, lines: { include: { item: true } } }
      });
      const warning=await allocatePurchase(tx,auth,saved,data.lines,data.requestKey);
      return {...saved,warning};

}

app.use("/api/procurement",requireModule("procurement"),procurement(prisma,async(tx,auth,input)=>{
  const saved=await createPO(tx,auth,purchaseOrderInput.parse(input));
  return {id:saved.id,number:saved.poNumber};
}));

app.post("/api/purchases", requirePermission("Purchase", "create"), async (req, res) => {
  const parsed = purchaseOrderInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a purchase order number, date, supplier, status, and at least one valid item line." });

  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.status(409).json({ error: "Create a company before adding purchase orders." });
    const requestedIds = parsed.data.lines.map((line) => line.itemId);
    const companyItems = await prisma.item.findMany({ where: { companyId: company.id, isActive: true, id: { in: requestedIds } }, select: { id: true } });
    if (companyItems.length !== requestedIds.length) return res.status(400).json({ error: "One or more selected items are unavailable for this company." });

    const order = await prisma.$transaction(async (tx) => {
      return createPO(tx,req.smartbizAuth!,parsed.data);
    },{timeout:20000});

    res.status(201).json({
      id: order.id, warning:order.warning,
      number: order.poNumber,
      supplier: order.supplier.name,
      date: order.orderDate.toISOString().slice(0, 10),
      status: order.status,
      lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), total: Number(line.lineTotal) })),
      total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0)
    });
  } catch (error) {
    if(error instanceof Problem)return res.status(error.status).json({error:error.message});
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ error: "This purchase order number already exists for the company." });
    }
    const message = error instanceof Error && ["Select an active supplier for this company.", "Select an active site belonging to the chosen supplier.", "Select a warehouse belonging to this company."].includes(error.message)
      ? error.message : errorMessage(error);
    res.status(400).json({ error: message });
  }
});

app.put("/api/purchases/:id", requirePermission("Purchase", "edit"), async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = purchaseOrderInput.safeParse(req.body);
  if (!id.success) return res.status(400).json({ error: "Invalid purchase order id." });
  if (!parsed.success) return res.status(400).json({ error: "Enter a purchase order number, date, supplier, status, and at least one valid item line." });
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.status(404).json({ error: "Purchase order not found." });
    const existingOrder = await prisma.purchaseOrder.findFirst({ where: { id: id.data, companyId: company.id } });
    if (!existingOrder) return res.status(404).json({ error: "Purchase order not found." });
    if (existingOrder.status !== "DRAFT") return res.status(409).json({ error: "Only draft purchase orders can be edited." });
    const requestedIds = parsed.data.lines.map((line) => line.itemId);
    const companyItems = await prisma.item.findMany({ where: { companyId: company.id, isActive: true, id: { in: requestedIds } }, select: { id: true } });
    if (companyItems.length !== requestedIds.length) return res.status(400).json({ error: "One or more selected items are unavailable for this company." });

    const order = await prisma.$transaction(async (tx) => {
      await checkDraft(tx,req.smartbizAuth!,existingOrder.id,parsed.data.lines);
      let supplierId = parsed.data.supplierId;
      if (supplierId) {
        const supplier = await tx.supplier.findFirst({ where: { id: supplierId, companyId: company.id, isActive: true }, select: { id: true } });
        if (!supplier) throw new Error("Select an active supplier for this company.");
      } else {
        const supplierName = parsed.data.newSupplierName!;
        const existing = await findPartner(tx,company.id,"supplier",supplierName);
        const supplier = existing ?? await tx.supplier.create({ data: { companyId: company.id, name: supplierName }, select: { id: true } });
        supplierId = supplier.id;
      }

      if (parsed.data.supplierSiteId) {
        const site = await tx.supplierSite.findFirst({ where: { id: parsed.data.supplierSiteId, supplierId, companyId: company.id, isActive: true }, select: { id: true } });
        if (!site) throw new Error("Select an active site belonging to the chosen supplier.");
      }
      if (parsed.data.warehouseId) {
        const warehouse = await tx.warehouse.findFirst({ where: { id: parsed.data.warehouseId, companyId: company.id }, select: { id: true } });
        if (!warehouse) throw new Error("Select a warehouse belonging to this company.");
      }

      const saved=await tx.purchaseOrder.update({
        where: { id: existingOrder.id, companyId: company.id, status: "DRAFT" },
        data: {
          supplierId,
          supplierSiteId: parsed.data.supplierSiteId || null,
          warehouseId: parsed.data.warehouseId || null,
          poNumber: existingOrder.poNumber,
          orderDate: new Date(`${parsed.data.orderDate}T00:00:00.000Z`),
          expectedDate: parsed.data.expectedDate ? new Date(`${parsed.data.expectedDate}T00:00:00.000Z`) : null,
          status: parsed.data.status,
          buyerName: parsed.data.buyerName || null,
          vendorReference: parsed.data.vendorReference || null,
          currencyCode: parsed.data.currencyCode.toUpperCase(),
          paymentTerms: parsed.data.paymentTerms || null,
          deliveryTerms: parsed.data.deliveryTerms || null,
          shippingMethod: parsed.data.shippingMethod || null,
          shipToName: parsed.data.shipToName || null,
          shipToContact: parsed.data.shipToContact || null,
          shipToPhone: parsed.data.shipToPhone || null,
          shipToAddress: parsed.data.shipToAddress || null,
          shipToCity: parsed.data.shipToCity || null,
          shipToState: parsed.data.shipToState || null,
          shipToPostalCode: parsed.data.shipToPostalCode || null,
          shipToCountry: parsed.data.shipToCountry || null,
          billToName: parsed.data.billToName || null,
          billToGstin: parsed.data.billToGstin || null,
          billToEmail: parsed.data.billToEmail || null,
          billToAddress: parsed.data.billToAddress || null,
          billToCity: parsed.data.billToCity || null,
          billToState: parsed.data.billToState || null,
          billToPostalCode: parsed.data.billToPostalCode || null,
          billToCountry: parsed.data.billToCountry || null,
          notes: parsed.data.notes || null,
          lines: {
            deleteMany: {},
            create: parsed.data.lines.map((line) => ({
              id:line.id,
              itemId: line.itemId,
              quantity: line.quantity,
              rate: line.rate,
              taxPercent: line.taxPercent,
              discountPercent: line.discountPercent,
              expectedDate: line.expectedDate ? new Date(`${line.expectedDate}T00:00:00.000Z`) : null,
              lineTotal: amounts(line.quantity, line.rate, line.taxPercent, line.discountPercent).total
            }))
          }
        },
        include: { supplier: true, lines: { include: { item: true } } }
      });
      const warning=await allocatePurchase(tx,req.smartbizAuth!,saved,parsed.data.lines,parsed.data.requestKey);
      return {...saved,warning};
    },{timeout:20000});

    res.json({
      id: order.id, warning:order.warning,
      number: order.poNumber,
      supplier: order.supplier.name,
      date: order.orderDate.toISOString().slice(0, 10),
      status: order.status,
      lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), total: Number(line.lineTotal) })),
      total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0)
    });
  } catch (error) {
    if(error instanceof Problem)return res.status(error.status).json({error:error.message});
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ error: "This purchase order number already exists for the company." });
    }
    const message = error instanceof Error && ["Select an active supplier for this company.", "Select an active site belonging to the chosen supplier.", "Select a warehouse belonging to this company."].includes(error.message)
      ? error.message : errorMessage(error);
    res.status(400).json({ error: message });
  }
});

app.get("/api/sales/options", requirePermission("Sales", "view"), async (req, res) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.json({ customers: [], items: [] });
    const [customers, items] = await Promise.all([
      prisma.customer.findMany({ where: { companyId: company.id, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      prisma.item.findMany({ where: { companyId: company.id, isActive: true }, include: { unit: true }, orderBy: { name: "asc" } })
    ]);
    res.json({ customers,taxes:(await presets(prisma,company.id,"tax-codes")).filter(v=>v.active), items: items.map((item) => ({ id: item.id, code: item.itemCode, name: item.name, unit: item.unit.code, sellingPrice: Number(item.sellingPrice) })) });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.get("/api/sales", requirePermission("Sales", "view"), async (req, res) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.json([]);
    const orders = await prisma.salesOrder.findMany({ where: { companyId: company.id }, include: { customer: true, lines: true }, orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }] });
    res.json(orders.map((order) => ({ id: order.id, number: order.orderNumber, customer: order.customer.name, date: order.orderDate.toISOString().slice(0, 10), status: order.status, lineCount: order.lines.length, total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0) })));
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.get("/api/sales/:id", requirePermission("Sales", "view"), async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid sales order id." });
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.status(404).json({ error: "Sales order not found." });
    const order = await prisma.salesOrder.findFirst({ where: { id: id.data, companyId: company.id }, include: { customer: true, lines: { include: { item: true } } } });
    if (!order) return res.status(404).json({ error: "Sales order not found." });
    res.json({ id: order.id, number: order.orderNumber, customerId: order.customerId, customer: order.customer.name, date: order.orderDate.toISOString().slice(0, 10), status: order.status, notes: order.notes ?? "", lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), total: Number(line.lineTotal) })), total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0) });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.post("/api/sales", requirePermission("Sales", "create"), async (req, res) => {
  const parsed = salesOrderInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter an order number, date, customer, status, and at least one valid item line." });
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.status(409).json({ error: "Create a company before adding sales orders." });
    const itemIds = parsed.data.lines.map((line) => line.itemId);
    const validItems = await prisma.item.findMany({ where: { companyId: company.id, isActive: true, id: { in: itemIds } }, select: { id: true } });
    if (validItems.length !== itemIds.length) return res.status(400).json({ error: "One or more selected items are unavailable for this company." });
    const order = await prisma.$transaction(async (tx) => {
      let customerId = parsed.data.customerId;
      if (customerId) {
        const customer = await tx.customer.findFirst({ where: { id: customerId, companyId: company.id, isActive: true }, select: { id: true } });
        if (!customer) throw new Error("Select an active customer for this company.");
      } else {
        const name = parsed.data.newCustomerName!;
        const existing = await findPartner(tx,company.id,"customer",name);
        customerId = (existing ?? await tx.customer.create({ data: { companyId: company.id, name }, select: { id: true } })).id;
      }
      return tx.salesOrder.create({ data: { companyId: company.id, customerId, orderNumber: await allocate(tx,company.id,"SO",parsed.data.orderDate), orderDate: new Date(`${parsed.data.orderDate}T00:00:00.000Z`), status: parsed.data.status, notes: parsed.data.notes || null, lines: { create: parsed.data.lines.map((line) => ({ itemId: line.itemId, quantity: line.quantity, rate: line.rate, taxPercent: line.taxPercent, lineTotal: amounts(line.quantity, line.rate, line.taxPercent).total })) } }, include: { customer: true, lines: { include: { item: true } } } });
    });
    res.status(201).json({ id: order.id, number: order.orderNumber, customer: order.customer.name, date: order.orderDate.toISOString().slice(0, 10), status: order.status, lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), total: Number(line.lineTotal) })), total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0) });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return res.status(409).json({ error: "This sales order number already exists for the company." });
    res.status(400).json({ error: error instanceof Error && error.message === "Select an active customer for this company." ? error.message : errorMessage(error) });
  }
});

app.put("/api/sales/:id", requirePermission("Sales", "edit"), async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = salesOrderInput.safeParse(req.body);
  if (!id.success) return res.status(400).json({ error: "Invalid sales order id." });
  if (!parsed.success) return res.status(400).json({ error: "Enter an order number, date, customer, status, and at least one valid item line." });
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.status(404).json({ error: "Sales order not found." });
    const existing = await prisma.salesOrder.findFirst({ where: { id: id.data, companyId: company.id } });
    if (!existing) return res.status(404).json({ error: "Sales order not found." });
    if (existing.status !== "DRAFT") return res.status(409).json({ error: "Only draft sales orders can be edited." });
    const itemIds = parsed.data.lines.map((line) => line.itemId);
    const validItems = await prisma.item.findMany({ where: { companyId: company.id, isActive: true, id: { in: itemIds } }, select: { id: true } });
    if (validItems.length !== itemIds.length) return res.status(400).json({ error: "One or more selected items are unavailable for this company." });
    const order = await prisma.$transaction(async (tx) => {
      let customerId = parsed.data.customerId;
      if (customerId) {
        const customer = await tx.customer.findFirst({ where: { id: customerId, companyId: company.id, isActive: true }, select: { id: true } });
        if (!customer) throw new Error("Select an active customer for this company.");
      } else {
        const name = parsed.data.newCustomerName!;
        const match = await findPartner(tx,company.id,"customer",name);
        customerId = (match ?? await tx.customer.create({ data: { companyId: company.id, name }, select: { id: true } })).id;
      }
      return tx.salesOrder.update({ where: { id: existing.id, companyId: company.id, status: "DRAFT" }, data: { customerId, orderNumber: existing.orderNumber, orderDate: new Date(`${parsed.data.orderDate}T00:00:00.000Z`), status: parsed.data.status, notes: parsed.data.notes || null, lines: { deleteMany: {}, create: parsed.data.lines.map((line) => ({ itemId: line.itemId, quantity: line.quantity, rate: line.rate, taxPercent: line.taxPercent, lineTotal: amounts(line.quantity, line.rate, line.taxPercent).total })) } }, include: { customer: true, lines: { include: { item: true } } } });
    });
    res.json({ id: order.id, number: order.orderNumber, customer: order.customer.name, date: order.orderDate.toISOString().slice(0, 10), status: order.status, lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), total: Number(line.lineTotal) })), total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0) });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return res.status(409).json({ error: "This sales order number already exists for the company." });
    res.status(400).json({ error: error instanceof Error && error.message === "Select an active customer for this company." ? error.message : errorMessage(error) });
  }
});

app.get("/api/customers", requirePermission("Masters", "view"), async (req, res) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.json([]);
    const customers = await prisma.customer.findMany({
      where: { companyId: company.id, isActive: true },
      include: { sites: { where: { isActive: true }, orderBy: [{ isPrimary: "desc" }, { siteName: "asc" }] } },
      orderBy: { name: "asc" }
    });
    res.json(customers.map((customer) => ({
      id: customer.id,
      name: customer.name,
      contactPerson: customer.contactPerson,
      phone: customer.phone,
      email: customer.email,
      gstin: customer.gstin,
      address: customer.address,
      openingBalance: Number(customer.openingBalance),
      sites: customer.sites.map((site) => ({ id: site.id, siteCode: site.siteCode, siteName: site.siteName, siteType: site.siteType, city: site.city, state: site.state, isPrimary: site.isPrimary }))
    })));
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.post("/api/customers", requirePermission("Masters", "create"), async (req, res) => {
  const parsed = customerInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a customer name and at least one valid site." });
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.status(409).json({ error: "Create a company before adding customers." });
    const customer = await prisma.$transaction(async tx=>{
      if(await findPartner(tx,company.id,"customer",parsed.data.name))
        throw new PartnerConflict("A customer with this name already exists. Use the existing record.");
      return tx.customer.create({ data: {
      companyId: company.id,
      name: parsed.data.name,
      contactPerson: parsed.data.contactPerson || null,
      phone: parsed.data.phone || null,
      email: parsed.data.email || null,
      gstin: parsed.data.gstin || null,
      address: parsed.data.address || null,
      openingBalance: parsed.data.openingBalance,
      sites: { create: parsed.data.sites.map((site, index) => ({
        company: { connect: { id: company.id } },
        siteCode: site.siteCode,
        siteName: site.siteName,
        siteType: site.siteType,
        contactPerson: site.contactPerson || null,
        phone: site.phone || null,
        email: site.email || null,
        gstin: site.gstin || null,
        address: site.address || null,
        city: site.city || null,
        state: site.state || null,
        postalCode: site.postalCode || null,
        isPrimary: site.isPrimary || index === 0
      })) }
    }, include: { sites: true } });
    });
    res.status(201).json({ id: customer.id, name: customer.name, sites: customer.sites.map((site) => ({ id: site.id, siteCode: site.siteCode, siteName: site.siteName, siteType: site.siteType, isPrimary: site.isPrimary })) });
  } catch (error) {
    if(error instanceof PartnerConflict)return res.status(409).json({error:error.message});
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return res.status(409).json({ error: "A customer with this name or site code already exists." });
    res.status(400).json({ error: errorMessage(error) });
  }
});

app.post("/api/customers/:customerId/sites", requirePermission("Masters", "create"), async (req, res) => {
  const parsed = customerSiteInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid customer site code and name." });
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.status(409).json({ error: "Create a company before adding customer sites." });
    const customer = await prisma.customer.findFirst({ where: { id: String(req.params.customerId), companyId: company.id, isActive: true }, select: { id: true } });
    if (!customer) return res.status(404).json({ error: "Customer not found." });
    const site = await prisma.$transaction(async (tx) => {
      if (parsed.data.isPrimary) await tx.customerSite.updateMany({ where: { customerId: customer.id, isPrimary: true }, data: { isPrimary: false } });
      return tx.customerSite.create({ data: {
        companyId: company.id,
        customerId: customer.id,
        siteCode: parsed.data.siteCode,
        siteName: parsed.data.siteName,
        siteType: parsed.data.siteType,
        contactPerson: parsed.data.contactPerson || null,
        phone: parsed.data.phone || null,
        email: parsed.data.email || null,
        gstin: parsed.data.gstin || null,
        address: parsed.data.address || null,
        city: parsed.data.city || null,
        state: parsed.data.state || null,
        postalCode: parsed.data.postalCode || null,
        isPrimary: parsed.data.isPrimary
      } });
    });
    res.status(201).json({ id: site.id, siteCode: site.siteCode, siteName: site.siteName, siteType: site.siteType, isPrimary: site.isPrimary });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return res.status(409).json({ error: "That site code already exists for this customer." });
    res.status(400).json({ error: errorMessage(error) });
  }
});

app.get("/api/suppliers", requirePermission("Masters", "view"), async (req, res) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.json([]);
    const suppliers = await prisma.supplier.findMany({
      where: { companyId: company.id, isActive: true },
      include: {
        sites: {
          where: { isActive: true },
          orderBy: [{ isPrimary: "desc" }, { siteName: "asc" }],
          select: { id: true, siteCode: true, siteName: true, siteType: true, city: true, state: true, isPrimary: true }
        }
      },
      orderBy: { name: "asc" }
    });
    res.json(suppliers.map((supplier) => ({
      id: supplier.id,
      name: supplier.name,
      contactPerson: supplier.contactPerson,
      phone: supplier.phone,
      email: supplier.email,
      gstin: supplier.gstin,
      address: supplier.address,
      openingBalance: Number(supplier.openingBalance),
      sites: supplier.sites
    })));
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.post("/api/suppliers", requirePermission("Masters", "create"), async (req, res) => {
  const parsed = supplierInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a supplier name and at least one valid site." });
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.status(409).json({ error: "Create a company before adding suppliers." });
    const supplier = await prisma.$transaction(async tx=>{
      if(await findPartner(tx,company.id,"supplier",parsed.data.name))
        throw new PartnerConflict("A supplier with this name already exists. Use the existing record.");
      return tx.supplier.create({
      data: {
        companyId: company.id,
        name: parsed.data.name,
        contactPerson: parsed.data.contactPerson || null,
        phone: parsed.data.phone || null,
        email: parsed.data.email || null,
        gstin: parsed.data.gstin || null,
        address: parsed.data.address || null,
        openingBalance: parsed.data.openingBalance,
        sites: {
          create: parsed.data.sites.map((site, index) => ({
            company: { connect: { id: company.id } },
            siteCode: site.siteCode,
            siteName: site.siteName,
            siteType: site.siteType,
            contactPerson: site.contactPerson || null,
            phone: site.phone || null,
            email: site.email || null,
            gstin: site.gstin || null,
            address: site.address || null,
            city: site.city || null,
            state: site.state || null,
            postalCode: site.postalCode || null,
            isPrimary: site.isPrimary || index === 0
          }))
        }
      },
      include: { sites: true }
    });
    });
    res.status(201).json({
      id: supplier.id,
      name: supplier.name,
      sites: supplier.sites.map((site) => ({ id: site.id, siteCode: site.siteCode, siteName: site.siteName, siteType: site.siteType, isPrimary: site.isPrimary }))
    });
  } catch (error) {
    if(error instanceof PartnerConflict)return res.status(409).json({error:error.message});
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ error: "A supplier with this name already exists for the company." });
    }
    res.status(400).json({ error: errorMessage(error) });
  }
});

app.post("/api/suppliers/:supplierId/sites", requirePermission("Masters", "create"), async (req, res) => {
  const parsed = siteInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid supplier site code and name." });
  try {
    const company = await prisma.company.findUnique({ where: { id: req.smartbizAuth!.companyId } });
    if (!company) return res.status(409).json({ error: "Create a company before adding supplier sites." });
    const supplier = await prisma.supplier.findFirst({ where: { id: String(req.params.supplierId), companyId: company.id, isActive: true }, select: { id: true } });
    if (!supplier) return res.status(404).json({ error: "Supplier not found." });
    const site = await prisma.$transaction(async (tx) => {
      if (parsed.data.isPrimary) await tx.supplierSite.updateMany({ where: { supplierId: supplier.id, isPrimary: true }, data: { isPrimary: false } });
      return tx.supplierSite.create({
        data: {
          companyId: company.id,
          supplierId: supplier.id,
          siteCode: parsed.data.siteCode,
          siteName: parsed.data.siteName,
          siteType: parsed.data.siteType,
          contactPerson: parsed.data.contactPerson || null,
          phone: parsed.data.phone || null,
          email: parsed.data.email || null,
          gstin: parsed.data.gstin || null,
          address: parsed.data.address || null,
          city: parsed.data.city || null,
          state: parsed.data.state || null,
          postalCode: parsed.data.postalCode || null,
          isPrimary: parsed.data.isPrimary
        }
      });
    });
    res.status(201).json({ id: site.id, supplierId: site.supplierId, siteCode: site.siteCode, siteName: site.siteName, siteType: site.siteType, isPrimary: site.isPrimary });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ error: "This site code already exists for the supplier." });
    }
    res.status(400).json({ error: errorMessage(error) });
  }
});

app.get("/api/settings/company", requirePermission("Settings", "view"), async (req, res) => {
  try {
    const company = await getCurrentCompany(req);
    if (!company) return res.status(404).json({ error: "Company not found." });
    const settings = await prisma.companySettings.upsert({ where: { companyId: company.id }, create: { companyId: company.id }, update: {}, select: { pan: true, financialYearStartMonth: true, dateFormat: true, timeFormat: true, timezone: true } });
    res.json({ name: company.name, legalName: company.legalName ?? "", gstin: company.gstin ?? "", email: company.email ?? "", phone: company.phone ?? "", address: company.address ?? "", stateCode: company.stateCode ?? "", currencyCode: company.currencyCode.trim(), ...settings, pan: settings.pan ?? "" });
  } catch (error) { res.status(503).json({ error: errorMessage(error) }); }
});

app.put("/api/settings/company", requirePermission("Settings", "edit"), requireSettingsAdmin, async (req, res) => {
  const parsed = companySettingsInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Review the company details and correct any invalid values." });
  try {
    const auth = req.smartbizAuth!;
    await prisma.$transaction(async (tx) => {
      await tx.company.update({ where: { id: auth.companyId }, data: { name: parsed.data.name, legalName: parsed.data.legalName || null, gstin: parsed.data.gstin || null, email: parsed.data.email || null, phone: parsed.data.phone || null, address: parsed.data.address || null, stateCode: parsed.data.stateCode || null, currencyCode: parsed.data.currencyCode } });
      await tx.companySettings.upsert({ where: { companyId: auth.companyId }, create: { companyId: auth.companyId, pan: parsed.data.pan || null, financialYearStartMonth: parsed.data.financialYearStartMonth, dateFormat: parsed.data.dateFormat, timeFormat: parsed.data.timeFormat, timezone: parsed.data.timezone }, update: { pan: parsed.data.pan || null, financialYearStartMonth: parsed.data.financialYearStartMonth, dateFormat: parsed.data.dateFormat, timeFormat: parsed.data.timeFormat, timezone: parsed.data.timezone, updatedAt: new Date() } });
      await tx.auditLog.create({ data: { companyId: auth.companyId, actorUserId: auth.userId, action: "company.settings.updated", entityType: "Company", entityId: auth.companyId, details: { fields: Object.keys(parsed.data) } } });
    });
    res.json({ saved: true });
  } catch (error) { res.status(400).json({ error: errorMessage(error) }); }
});

app.get("/api/admin/users", requirePermission("Settings", "view"), requireSettingsAdmin, async (req, res) => {
  const parsed = userPageInput.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Invalid user search or page." });
  const { page, pageSize, search } = parsed.data;
  try {
    const where: Prisma.UserWhereInput = { companyId: req.smartbizAuth!.companyId, ...(search ? { OR: [{ fullName: { contains: search, mode: "insensitive" } }, { username: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }] } : {}) };
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({ where, orderBy: { fullName: "asc" }, skip: (page - 1) * pageSize, take: pageSize, select: { id: true, fullName: true, username: true, email: true, isActive: true, createdAt: true, updatedAt: true, lastLoginAt: true, roles: { include: { role: { select: { id: true, name: true } } } } } })
    ]);
    res.json({ users: users.map((user) => ({ ...user, roles: user.roles.map((entry) => entry.role) })), page, pageSize, total });
  } catch (error) { res.status(503).json({ error: errorMessage(error) }); }
});

app.post("/api/admin/users", requirePermission("Settings", "create"), requireSettingsAdmin, async (req, res) => {
  const parsed = userCreateInput.safeParse(req.body);
  if (!parsed.success || !passwordPolicy(parsed.data?.password ?? "")) return res.status(400).json({ error: "Use valid account details and a password of at least 12 characters with three character types." });
  const auth = req.smartbizAuth!;
  try {
    const roleIds = [...new Set(parsed.data.roleIds)];
    const roles = await prisma.role.findMany({ where: { id: { in: roleIds }, companyId: auth.companyId, isActive: true } });
    if (roles.length !== roleIds.length) return res.status(400).json({ error: "Select active roles belonging to this company." });
    if (roles.some((role) => role.name === "Super Admin") && !auth.roleNames.includes("Super Admin")) return res.status(403).json({ error: "Only a Super Admin can assign the Super Admin role." });
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({ data: { companyId: auth.companyId, fullName: parsed.data.fullName, username: parsed.data.username.toLowerCase(), email: parsed.data.email.toLowerCase(), passwordHash: await hashPassword(parsed.data.password) } });
      await tx.userRole.createMany({ data: roles.map((role) => ({ companyId: auth.companyId, userId: created.id, roleId: role.id })) });
      await tx.auditLog.create({ data: { companyId: auth.companyId, actorUserId: auth.userId, action: "user.created", entityType: "User", entityId: created.id, details: { roles: roles.map((role) => role.name) } } });
      return created;
    });
    res.status(201).json({ id: user.id, fullName: user.fullName, username: user.username, email: user.email, isActive: user.isActive });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return res.status(409).json({ error: "Username or email is already in use for this company." });
    res.status(400).json({ error: errorMessage(error) });
  }
});

app.put("/api/admin/users/:id", requirePermission("Settings", "edit"), requireSettingsAdmin, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = userUpdateInput.safeParse(req.body);
  if (!id.success || !parsed.success) return res.status(400).json({ error: "Review the user details and assigned roles." });
  const auth = req.smartbizAuth!;
  try {
    const existing = await prisma.user.findFirst({ where: { id: id.data, companyId: auth.companyId }, include: { roles: { include: { role: true } } } });
    if (!existing) return res.status(404).json({ error: "User not found." });
    if (id.data === auth.userId && (!parsed.data.isActive || parsed.data.roleIds.length !== existing.roles.length || parsed.data.roleIds.some((roleId) => !existing.roles.some((entry) => entry.roleId === roleId)))) return res.status(403).json({ error: "You cannot deactivate your own account or change your own roles." });
    if (existing.roles.some((entry) => entry.role.name === "Super Admin") && !auth.roleNames.includes("Super Admin")) return res.status(403).json({ error: "Only a Super Admin can modify this account." });
    const roleIds = [...new Set(parsed.data.roleIds)];
    const roles = await prisma.role.findMany({ where: { id: { in: roleIds }, companyId: auth.companyId, isActive: true } });
    if (roles.length !== roleIds.length) return res.status(400).json({ error: "Select active roles belonging to this company." });
    if (roles.some((role) => role.name === "Super Admin") && !auth.roleNames.includes("Super Admin")) return res.status(403).json({ error: "Only a Super Admin can assign the Super Admin role." });
    const wasAdmin = existing.roles.some((entry) => ["Company Admin", "Super Admin"].includes(entry.role.name));
    const remainsAdmin = roles.some((role) => role.isSystem && ["Company Admin", "Super Admin"].includes(role.name)) && parsed.data.isActive;
    if (wasAdmin && !remainsAdmin) {
      const otherAdmins = await prisma.user.count({ where: { companyId: auth.companyId, isActive: true, id: { not: existing.id }, roles: { some: { role: { isSystem: true, isActive: true, name: { in: ["Company Admin", "Super Admin"] } } } } } });
      if (otherAdmins === 0) return res.status(409).json({ error: "The last active Company Admin cannot be removed or deactivated." });
    }
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.user.update({ where: { id: existing.id }, data: { fullName: parsed.data.fullName, username: parsed.data.username.toLowerCase(), email: parsed.data.email.toLowerCase(), isActive: parsed.data.isActive, updatedAt: new Date() } });
      await tx.userRole.deleteMany({ where: { companyId: auth.companyId, userId: result.id } });
      await tx.userRole.createMany({ data: roles.map((role) => ({ companyId: auth.companyId, userId: result.id, roleId: role.id })) });
      if (!result.isActive) await tx.authSession.updateMany({ where: { companyId: auth.companyId, userId: result.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: { companyId: auth.companyId, actorUserId: auth.userId, action: "user.updated", entityType: "User", entityId: result.id, details: { isActive: result.isActive, roles: roles.map((role) => role.name) } } });
      return result;
    });
    res.json({ id: updated.id, fullName: updated.fullName, username: updated.username, email: updated.email, isActive: updated.isActive });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return res.status(409).json({ error: "Username or email is already in use for this company." });
    res.status(400).json({ error: errorMessage(error) });
  }
});

app.post("/api/auth/change-password", requireAuth, async (req, res) => {
  const schema = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(12).max(200) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !passwordPolicy(parsed.data?.newPassword ?? "")) return res.status(400).json({ error: "Use a new password of at least 12 characters with three character types." });
  const auth = req.smartbizAuth!;
  const user = await prisma.user.findFirst({ where: { id: auth.userId, companyId: auth.companyId } });
  if (!user || !(await verifyPassword(parsed.data.currentPassword, user.passwordHash))) return res.status(400).json({ error: "Current password is incorrect." });
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(parsed.data.newPassword), updatedAt: new Date() } });
    await tx.authSession.updateMany({ where: { companyId: auth.companyId, userId: auth.userId, id: { not: auth.sessionId }, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.auditLog.create({ data: { companyId: auth.companyId, actorUserId: auth.userId, action: "user.password_changed", entityType: "User", entityId: user.id } });
  });
  res.json({ changed: true });
});

app.post("/api/admin/users/:id/reset-password", requirePermission("Settings", "edit"), requireSettingsAdmin, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = z.object({ newPassword: z.string().min(12).max(200) }).safeParse(req.body);
  if (!id.success || !parsed.success || !passwordPolicy(parsed.data?.newPassword ?? "")) return res.status(400).json({ error: "Use a password of at least 12 characters with three character types." });
  const auth = req.smartbizAuth!;
  if (id.data === auth.userId) return res.status(400).json({ error: "Use Change password for your own account." });
  const target = await prisma.user.findFirst({ where: { id: id.data, companyId: auth.companyId } });
  if (!target) return res.status(404).json({ error: "User not found." });
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { passwordHash: await hashPassword(parsed.data.newPassword), updatedAt: new Date() } });
    await tx.authSession.updateMany({ where: { companyId: auth.companyId, userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.auditLog.create({ data: { companyId: auth.companyId, actorUserId: auth.userId, action: "user.password_reset", entityType: "User", entityId: target.id } });
  });
  res.json({ reset: true, sessionsRevoked: true });
});

app.get("/api/admin/roles", requirePermission("Settings", "view"), requireSettingsAdmin, async (req, res) => {
  try {
    const companyId = req.smartbizAuth!.companyId;
    const [roles, permissions] = await Promise.all([
      prisma.role.findMany({ where: { companyId }, orderBy: [{ isSystem: "desc" }, { name: "asc" }], include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } } }),
      prisma.permission.findMany({ where: { companyId }, orderBy: [{ module: "asc" }, { action: "asc" }] })
    ]);
    res.json({ roles: roles.map((role) => ({ id: role.id, name: role.name, description: role.description, isSystem: role.isSystem, isActive: role.isActive, userCount: role._count.users, permissionIds: role.permissions.map((entry) => entry.permissionId) })), permissions });
  } catch (error) { res.status(503).json({ error: errorMessage(error) }); }
});

app.post("/api/admin/roles", requirePermission("Settings", "create"), requireSettingsAdmin, async (req, res) => {
  const parsed = customRoleInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a role name and valid permissions." });
  const auth = req.smartbizAuth!;
  try {
    const ids = [...new Set(parsed.data.permissionIds)];
    const valid = await prisma.permission.count({ where: { companyId: auth.companyId, id: { in: ids } } });
    if (valid !== ids.length) return res.status(400).json({ error: "Permissions must belong to this company." });
    const role = await prisma.$transaction(async (tx) => {
      const created = await tx.role.create({ data: { companyId: auth.companyId, name: parsed.data.name, description: parsed.data.description || null, isSystem: false } });
      if (ids.length) await tx.rolePermission.createMany({ data: ids.map((permissionId) => ({ companyId: auth.companyId, roleId: created.id, permissionId })) });
      await tx.auditLog.create({ data: { companyId: auth.companyId, actorUserId: auth.userId, action: "role.created", entityType: "Role", entityId: created.id, details: { name: created.name, permissionCount: ids.length } } });
      return created;
    });
    res.status(201).json({ id: role.id, name: role.name });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return res.status(409).json({ error: "A role with this name already exists." });
    res.status(400).json({ error: errorMessage(error) });
  }
});

app.put("/api/admin/roles/:id", requirePermission("Settings", "edit"), requireSettingsAdmin, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = customRoleInput.safeParse(req.body);
  if (!id.success || !parsed.success) return res.status(400).json({ error: "Enter a role name and valid permissions." });
  const auth = req.smartbizAuth!;
  try {
    const role = await prisma.role.findFirst({ where: { id: id.data, companyId: auth.companyId } });
    if (!role) return res.status(404).json({ error: "Role not found." });
    if (role.isSystem) return res.status(403).json({ error: "Built-in roles are protected from editing." });
    const ids = [...new Set(parsed.data.permissionIds)];
    const valid = await prisma.permission.count({ where: { companyId: auth.companyId, id: { in: ids } } });
    if (valid !== ids.length) return res.status(400).json({ error: "Permissions must belong to this company." });
    await prisma.$transaction(async (tx) => {
      await tx.role.update({ where: { id: role.id }, data: { name: parsed.data.name, description: parsed.data.description || null, updatedAt: new Date() } });
      await tx.rolePermission.deleteMany({ where: { companyId: auth.companyId, roleId: role.id } });
      if (ids.length) await tx.rolePermission.createMany({ data: ids.map((permissionId) => ({ companyId: auth.companyId, roleId: role.id, permissionId })) });
      await tx.auditLog.create({ data: { companyId: auth.companyId, actorUserId: auth.userId, action: "role.updated", entityType: "Role", entityId: role.id, details: { name: parsed.data.name, permissionCount: ids.length } } });
    });
    res.json({ saved: true });
  } catch (error) { res.status(400).json({ error: errorMessage(error) }); }
});

app.delete("/api/admin/roles/:id", requirePermission("Settings", "delete"), requireSettingsAdmin, async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid role id." });
  const auth = req.smartbizAuth!;
  const role = await prisma.role.findFirst({ where: { id: id.data, companyId: auth.companyId }, include: { _count: { select: { users: true } } } });
  if (!role) return res.status(404).json({ error: "Role not found." });
  if (role.isSystem) return res.status(403).json({ error: "Built-in roles cannot be deleted." });
  if (role._count.users > 0) return res.status(409).json({ error: "Remove this role from users before deleting it." });
  await prisma.$transaction(async (tx) => { await tx.role.delete({ where: { id: role.id } }); await tx.auditLog.create({ data: { companyId: auth.companyId, actorUserId: auth.userId, action: "role.deleted", entityType: "Role", entityId: role.id, details: { name: role.name } } }); });
  res.status(204).end();
});

const appSettingDefaults = {
  inventory: { allowNegativeStock: false, defaultWarehouseId: "", valuationMethod: "weighted_average" },
  purchase: { approvalRequired: false, documentPrefix: "PO-", nextNumber: 1, defaultPaymentTerms: "Net 30" },
  sales: { approvalRequired: false, orderPrefix: "SO-", invoicePrefix: "INV-", nextNumber: 1 },
  production: { approvalRequired: false, orderPrefix: "PRD-", nextNumber: 1, issuePolicy: "manual" },
  general: { mandatoryFields: [] as string[] }
};
app.get("/api/settings/application", requirePermission("Settings", "view"), async (req, res) => {
  const companyId = req.smartbizAuth!.companyId;
  try {
    const rows = await prisma.applicationSetting.findMany({ where: { companyId,category:{in:Object.keys(appSettingDefaults)} } });
    const settings = structuredClone(appSettingDefaults) as Record<string, Record<string, unknown>>;
    for (const row of rows) if (settings[row.category]) settings[row.category][row.key] = row.value;
    settings.inventory.defaultWarehouseId=(await prisma.warehouse.findFirst({where:{companyId,isDefault:true}}))?.id||"";
    res.json(settings);
  } catch (error) { res.status(503).json({ error: errorMessage(error) }); }
});

app.put("/api/settings/application", requirePermission("Settings", "edit"), requireSettingsAdmin, async (req, res) => {
  const parsed = applicationSettingsInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Review the application settings and correct any invalid values." });
  const auth = req.smartbizAuth!;
  if (parsed.data.inventory.defaultWarehouseId) {
    const warehouse = await prisma.warehouse.findFirst({ where: { id: parsed.data.inventory.defaultWarehouseId, companyId: auth.companyId } });
    if (!warehouse) return res.status(400).json({ error: "Default warehouse must belong to this company." });
  }
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM companies WHERE id=${auth.companyId}::uuid FOR UPDATE`;
      await setDefault(tx,auth.companyId,parsed.data.inventory.defaultWarehouseId);
      for (const [category, values] of Object.entries(parsed.data)) for (const [key, value] of Object.entries(values)) {
        await tx.applicationSetting.upsert({ where: { companyId_category_key: { companyId: auth.companyId, category, key } }, create: { companyId: auth.companyId, category, key, value: value as Prisma.InputJsonValue }, update: { value: value as Prisma.InputJsonValue, updatedAt: new Date() } });
      }
      await tx.auditLog.create({ data: { companyId: auth.companyId, actorUserId: auth.userId, action: "application.settings.updated", entityType: "ApplicationSetting", details: { categories: Object.keys(parsed.data) } } });
    });
    res.json({ saved: true });
  } catch (error) { res.status(400).json({ error: errorMessage(error) }); }
});

app.get("/api/settings/notifications", requirePermission("Settings", "view"), async (req, res) => {
  try {
    const rows = await prisma.notificationPreference.findMany({ where: { companyId: req.smartbizAuth!.companyId, userId: req.smartbizAuth!.userId }, orderBy: { key: "asc" } });
    const known = ["lowStock", "purchase", "production", "sales", "approval"];
    res.json(known.map((key) => rows.find((row) => row.key === key) ?? { key, inAppEnabled: true, emailEnabled: false }));
  } catch (error) { res.status(503).json({ error: errorMessage(error) }); }
});

app.put("/api/settings/notifications", requirePermission("Settings", "edit"), async (req, res) => {
  const parsed = preferencesInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid notification preferences." });
  const auth = req.smartbizAuth!;
  try {
    await prisma.$transaction(async (tx) => {
      for (const pref of parsed.data) await tx.notificationPreference.upsert({ where: { userId_key: { userId: auth.userId, key: pref.key } }, create: { ...pref, companyId: auth.companyId, userId: auth.userId }, update: { inAppEnabled: pref.inAppEnabled, emailEnabled: pref.emailEnabled, updatedAt: new Date() } });
      await tx.auditLog.create({ data: { companyId: auth.companyId, actorUserId: auth.userId, action: "notification.preferences.updated", entityType: "NotificationPreference", entityId: auth.userId } });
    });
    res.json({ saved: true });
  } catch (error) { res.status(400).json({ error: errorMessage(error) }); }
});

app.get("/api/settings/audit", requirePermission("Settings", "view"), requireSettingsAdmin, async (req, res) => {
  const auth = req.smartbizAuth!;
  try {
    const [auditLogs, loginHistory] = await Promise.all([
      prisma.auditLog.findMany({ where: { companyId: auth.companyId }, orderBy: { createdAt: "desc" }, take: 100, include: { actor: { select: { fullName: true, username: true } } } }),
      prisma.loginHistory.findMany({ where: { companyId: auth.companyId }, orderBy: { occurredAt: "desc" }, take: 100, include: { user: { select: { fullName: true, username: true } } } })
    ]);
    res.json({ auditLogs, loginHistory });
  } catch (error) { res.status(503).json({ error: errorMessage(error) }); }
});

app.get("/api/settings/backups", requirePermission("BackupRecovery", "view"), requireSettingsAdmin, async (req, res) => {
  try {
    const companyId = req.smartbizAuth!.companyId;
    const [settings, runs] = await Promise.all([prisma.backupSettings.upsert({ where: { companyId }, create: { companyId }, update: {} }), prisma.backupRun.findMany({ where: { companyId }, orderBy: { startedAt: "desc" }, take: 50 })]);
    res.json({ settings, runs, runnerAvailable: false });
  } catch (error) { res.status(503).json({ error: errorMessage(error) }); }
});

app.put("/api/settings/backups", requirePermission("BackupRecovery", "edit"), requireSettingsAdmin, async (req, res) => {
  const parsed = z.object({ enabled: z.boolean(), frequency: z.enum(["daily", "weekly", "monthly"]), retentionDays: z.number().int().min(1).max(3650), provider: z.enum(["local", "google_drive"]), googleDriveConfigured: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid backup preferences." });
  const auth = req.smartbizAuth!;
  try {
    const settings = await prisma.backupSettings.upsert({ where: { companyId: auth.companyId }, create: { companyId: auth.companyId, ...parsed.data }, update: { ...parsed.data, updatedAt: new Date() } });
    await audit(auth, "backup.settings.updated", "BackupSettings", auth.companyId, { enabled: settings.enabled, frequency: settings.frequency, provider: settings.provider, retentionDays: settings.retentionDays });
    res.json(settings);
  } catch (error) { res.status(400).json({ error: errorMessage(error) }); }
});

app.post("/api/settings/backups/run", requirePermission("BackupRecovery", "create"), requireSettingsAdmin, async (req, res) => {
  const run = await prisma.backupRun.create({ data: { companyId: req.smartbizAuth!.companyId, status: "not_implemented", provider: "local", completedAt: new Date(), message: "Backup execution is not configured in this deployment." } });
  await audit(req.smartbizAuth!, "backup.run.requested", "BackupRun", run.id, { status: run.status });
  res.status(501).json({ error: "Backup execution is not configured. No backup was created.", run });
});

app.get("/api/settings/system", requirePermission("Settings", "view"), async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ version: process.env.npm_package_version ?? "0.1.0", database: "Connected", api: "Healthy", deploymentMode: process.env.DEPLOYMENT_MODE === "cloud" ? "Cloud" : "Local", companyId: req.smartbizAuth!.companyId });
  } catch { res.json({ version: process.env.npm_package_version ?? "0.1.0", database: "Unavailable", api: "Healthy", deploymentMode: process.env.DEPLOYMENT_MODE === "cloud" ? "Cloud" : "Local" }); }
});

const port = Number(process.env.PORT ?? 4000);
export { app };
if (require.main === module) app.listen(port, () => console.log(`SmartBiz API listening on http://localhost:${port}`));
