import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";

dotenv.config();
console.log(`DATABASE_URL loaded: ${Boolean(process.env.DATABASE_URL)}`);

const app = express();
const prisma = new PrismaClient();
app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_ORIGIN?.split(",") ?? ["http://localhost:5173", "http://127.0.0.1:5173"] }));
app.use(express.json());

const itemTypes = {
  "Raw Material": "RAW_MATERIAL",
  "Finished Good": "FINISHED_GOOD",
  "Semi Finished": "SEMI_FINISHED",
  Consumable: "CONSUMABLE"
} as const;

const itemInput = z.object({
  code: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(160),
  type: z.enum(["Raw Material", "Finished Good", "Semi Finished", "Consumable"]),
  unit: z.string().trim().min(1).max(12),
  stock: z.number().finite().min(0).default(0),
  minimumStock: z.number().finite().min(0).default(0)
});

const optionalEmail = z.preprocess((value) => value === "" ? undefined : value, z.string().trim().email().max(160).optional());

const purchaseOrderInput = z.object({
  poNumber: z.string().trim().min(1).max(40),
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
    itemId: z.string().uuid(),
    quantity: z.number().finite().positive().max(999999999999),
    rate: z.number().finite().min(0).max(999999999999),
    taxPercent: z.number().finite().min(0).max(100),
    discountPercent: z.number().finite().min(0).max(100).default(0),
    expectedDate: z.string().date().optional()
  })).min(1).max(100).refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length, "Each item can appear once per purchase order.")
}).refine((data) => Boolean(data.supplierId) !== Boolean(data.newSupplierName), "Select an existing supplier or enter a new supplier name.");

const salesOrderInput = z.object({
  orderNumber: z.string().trim().min(1).max(40),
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

app.get("/api/dashboard/summary", async (_req, res) => {
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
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

    const recentActivity = [
      ...recentSales.map((order) => ({ id: order.id, kind: "Sales order", number: order.orderNumber, party: order.customer.name, status: order.status, total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0), createdAt: order.createdAt })),
      ...recentPurchases.map((order) => ({ id: order.id, kind: "Purchase order", number: order.poNumber, party: order.supplier.name, status: order.status, total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0), createdAt: order.createdAt })),
      ...recentProduction.map((order) => ({ id: order.id, kind: "Production order", number: order.order_number, party: "", status: order.status, total: 0, createdAt: order.created_at }))
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 8);

    res.json({
      todaySales: Number(sales[0]?.total ?? 0),
      purchasesToday: Number(purchases[0]?.total ?? 0),
      lowStockItems: Number(lowStock[0]?.count ?? 0),
      openProductionOrders: Number(production[0]?.count ?? 0),
      recentActivity,
      asOf: new Date().toISOString()
    });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.get("/api/items/options", async (_req, res) => {
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    const units = company
      ? await prisma.unit.findMany({ where: { companyId: company.id }, orderBy: { code: "asc" }, select: { code: true, name: true } })
      : [];
    res.json({ companyName: company?.name ?? null, units });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.get("/api/items", async (_req, res) => {
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.json([]);
    const rows = await prisma.item.findMany({
      where: { companyId: company.id, isActive: true },
      include: { unit: true },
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
      unit: item.unit.code,
      stock: stockByItem.get(item.id) ?? 0,
      minimumStock: Number(item.minimumStock)
    })));
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.post("/api/items", async (req, res) => {
  const parsed = itemInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid item code, name, type, unit, and non-negative stock values." });

  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.status(409).json({ error: "Create a company and its units in the database before adding items." });
    const unit = await prisma.unit.findUnique({ where: { companyId_code: { companyId: company.id, code: parsed.data.unit } } });
    if (!unit) return res.status(400).json({ error: "Choose a unit configured for this company." });

    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.item.create({
        data: {
          companyId: company.id,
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
        await tx.$executeRaw`
          INSERT INTO inventory_transactions (company_id, item_id, warehouse_id, transaction_type, quantity_delta, reference_type)
          VALUES (${company.id}::uuid, ${created.id}::uuid, ${warehouseId}::uuid, 'STOCK_ADJUSTMENT', ${parsed.data.stock}, 'OPENING_BALANCE')
        `;
        await tx.$executeRaw`
          INSERT INTO stock_balances (company_id, item_id, warehouse_id, quantity)
          VALUES (${company.id}::uuid, ${created.id}::uuid, ${warehouseId}::uuid, ${parsed.data.stock})
          ON CONFLICT (company_id, item_id, warehouse_id)
          DO UPDATE SET quantity = stock_balances.quantity + EXCLUDED.quantity, updated_at = now()
        `;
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

app.get("/api/purchases/options", async (_req, res) => {
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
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
      items: items.map((item) => ({ id: item.id, code: item.itemCode, name: item.name, unit: item.unit.code }))
    });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.get("/api/purchases", async (_req, res) => {
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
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

app.get("/api/purchases/:id", async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid purchase order id." });
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.status(404).json({ error: "Purchase order not found." });
    const order = await prisma.purchaseOrder.findFirst({
      where: { id: id.data, companyId: company.id },
      include: { supplier: true, supplierSite: true, warehouse: true, lines: { include: { item: { include: { unit: true } } } } }
    });
    if (!order) return res.status(404).json({ error: "Purchase order not found." });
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
      lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, unit: line.item.unit.code, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), discountPercent: Number(line.discountPercent), expectedDate: line.expectedDate?.toISOString().slice(0, 10) ?? "", total: Number(line.lineTotal) })),
      total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0)
    });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.post("/api/purchases", async (req, res) => {
  const parsed = purchaseOrderInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a purchase order number, date, supplier, status, and at least one valid item line." });

  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.status(409).json({ error: "Create a company before adding purchase orders." });
    const requestedIds = parsed.data.lines.map((line) => line.itemId);
    const companyItems = await prisma.item.findMany({ where: { companyId: company.id, isActive: true, id: { in: requestedIds } }, select: { id: true } });
    if (companyItems.length !== requestedIds.length) return res.status(400).json({ error: "One or more selected items are unavailable for this company." });

    const order = await prisma.$transaction(async (tx) => {
      let supplierId = parsed.data.supplierId;
      if (supplierId) {
        const supplier = await tx.supplier.findFirst({ where: { id: supplierId, companyId: company.id, isActive: true }, select: { id: true } });
        if (!supplier) throw new Error("Select an active supplier for this company.");
      } else {
        const supplierName = parsed.data.newSupplierName!;
        const existing = await tx.supplier.findUnique({ where: { companyId_name: { companyId: company.id, name: supplierName } }, select: { id: true } });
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

      return tx.purchaseOrder.create({
        data: {
          companyId: company.id,
          supplierId,
          supplierSiteId: parsed.data.supplierSiteId || null,
          warehouseId: parsed.data.warehouseId || null,
          poNumber: parsed.data.poNumber,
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
            create: parsed.data.lines.map((line) => ({
              itemId: line.itemId,
              quantity: line.quantity,
              rate: line.rate,
              taxPercent: line.taxPercent,
              discountPercent: line.discountPercent,
              expectedDate: line.expectedDate ? new Date(`${line.expectedDate}T00:00:00.000Z`) : null,
              lineTotal: Math.round((line.quantity * line.rate * (1 - line.discountPercent / 100) * (1 + line.taxPercent / 100) + Number.EPSILON) * 100) / 100
            }))
          }
        },
        include: { supplier: true, lines: { include: { item: true } } }
      });
    });

    res.status(201).json({
      id: order.id,
      number: order.poNumber,
      supplier: order.supplier.name,
      date: order.orderDate.toISOString().slice(0, 10),
      status: order.status,
      lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), total: Number(line.lineTotal) })),
      total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0)
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ error: "This purchase order number already exists for the company." });
    }
    const message = error instanceof Error && ["Select an active supplier for this company.", "Select an active site belonging to the chosen supplier.", "Select a warehouse belonging to this company."].includes(error.message)
      ? error.message : errorMessage(error);
    res.status(400).json({ error: message });
  }
});

app.put("/api/purchases/:id", async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = purchaseOrderInput.safeParse(req.body);
  if (!id.success) return res.status(400).json({ error: "Invalid purchase order id." });
  if (!parsed.success) return res.status(400).json({ error: "Enter a purchase order number, date, supplier, status, and at least one valid item line." });
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.status(404).json({ error: "Purchase order not found." });
    const existingOrder = await prisma.purchaseOrder.findFirst({ where: { id: id.data, companyId: company.id } });
    if (!existingOrder) return res.status(404).json({ error: "Purchase order not found." });
    if (existingOrder.status !== "DRAFT") return res.status(409).json({ error: "Only draft purchase orders can be edited." });
    const requestedIds = parsed.data.lines.map((line) => line.itemId);
    const companyItems = await prisma.item.findMany({ where: { companyId: company.id, isActive: true, id: { in: requestedIds } }, select: { id: true } });
    if (companyItems.length !== requestedIds.length) return res.status(400).json({ error: "One or more selected items are unavailable for this company." });

    const order = await prisma.$transaction(async (tx) => {
      let supplierId = parsed.data.supplierId;
      if (supplierId) {
        const supplier = await tx.supplier.findFirst({ where: { id: supplierId, companyId: company.id, isActive: true }, select: { id: true } });
        if (!supplier) throw new Error("Select an active supplier for this company.");
      } else {
        const supplierName = parsed.data.newSupplierName!;
        const existing = await tx.supplier.findUnique({ where: { companyId_name: { companyId: company.id, name: supplierName } }, select: { id: true } });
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

      return tx.purchaseOrder.update({
        where: { id: existingOrder.id },
        data: {
          supplierId,
          supplierSiteId: parsed.data.supplierSiteId || null,
          warehouseId: parsed.data.warehouseId || null,
          poNumber: parsed.data.poNumber,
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
              itemId: line.itemId,
              quantity: line.quantity,
              rate: line.rate,
              taxPercent: line.taxPercent,
              discountPercent: line.discountPercent,
              expectedDate: line.expectedDate ? new Date(`${line.expectedDate}T00:00:00.000Z`) : null,
              lineTotal: Math.round((line.quantity * line.rate * (1 - line.discountPercent / 100) * (1 + line.taxPercent / 100) + Number.EPSILON) * 100) / 100
            }))
          }
        },
        include: { supplier: true, lines: { include: { item: true } } }
      });
    });

    res.json({
      id: order.id,
      number: order.poNumber,
      supplier: order.supplier.name,
      date: order.orderDate.toISOString().slice(0, 10),
      status: order.status,
      lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), total: Number(line.lineTotal) })),
      total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0)
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ error: "This purchase order number already exists for the company." });
    }
    const message = error instanceof Error && ["Select an active supplier for this company.", "Select an active site belonging to the chosen supplier.", "Select a warehouse belonging to this company."].includes(error.message)
      ? error.message : errorMessage(error);
    res.status(400).json({ error: message });
  }
});

app.get("/api/sales/options", async (_req, res) => {
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.json({ customers: [], items: [] });
    const [customers, items] = await Promise.all([
      prisma.customer.findMany({ where: { companyId: company.id, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      prisma.item.findMany({ where: { companyId: company.id, isActive: true }, include: { unit: true }, orderBy: { name: "asc" } })
    ]);
    res.json({ customers, items: items.map((item) => ({ id: item.id, code: item.itemCode, name: item.name, unit: item.unit.code, sellingPrice: Number(item.sellingPrice) })) });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.get("/api/sales", async (_req, res) => {
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.json([]);
    const orders = await prisma.salesOrder.findMany({ where: { companyId: company.id }, include: { customer: true, lines: true }, orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }] });
    res.json(orders.map((order) => ({ id: order.id, number: order.orderNumber, customer: order.customer.name, date: order.orderDate.toISOString().slice(0, 10), status: order.status, lineCount: order.lines.length, total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0) })));
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.get("/api/sales/:id", async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid sales order id." });
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.status(404).json({ error: "Sales order not found." });
    const order = await prisma.salesOrder.findFirst({ where: { id: id.data, companyId: company.id }, include: { customer: true, lines: { include: { item: true } } } });
    if (!order) return res.status(404).json({ error: "Sales order not found." });
    res.json({ id: order.id, number: order.orderNumber, customerId: order.customerId, customer: order.customer.name, date: order.orderDate.toISOString().slice(0, 10), status: order.status, notes: order.notes ?? "", lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), total: Number(line.lineTotal) })), total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0) });
  } catch (error) {
    res.status(503).json({ error: errorMessage(error) });
  }
});

app.post("/api/sales", async (req, res) => {
  const parsed = salesOrderInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter an order number, date, customer, status, and at least one valid item line." });
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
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
        const existing = await tx.customer.findUnique({ where: { companyId_name: { companyId: company.id, name } }, select: { id: true } });
        customerId = (existing ?? await tx.customer.create({ data: { companyId: company.id, name }, select: { id: true } })).id;
      }
      return tx.salesOrder.create({ data: { companyId: company.id, customerId, orderNumber: parsed.data.orderNumber, orderDate: new Date(`${parsed.data.orderDate}T00:00:00.000Z`), status: parsed.data.status, notes: parsed.data.notes || null, lines: { create: parsed.data.lines.map((line) => ({ itemId: line.itemId, quantity: line.quantity, rate: line.rate, taxPercent: line.taxPercent, lineTotal: Math.round((line.quantity * line.rate * (1 + line.taxPercent / 100) + Number.EPSILON) * 100) / 100 })) } }, include: { customer: true, lines: { include: { item: true } } } });
    });
    res.status(201).json({ id: order.id, number: order.orderNumber, customer: order.customer.name, date: order.orderDate.toISOString().slice(0, 10), status: order.status, lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), total: Number(line.lineTotal) })), total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0) });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return res.status(409).json({ error: "This sales order number already exists for the company." });
    res.status(400).json({ error: error instanceof Error && error.message === "Select an active customer for this company." ? error.message : errorMessage(error) });
  }
});

app.put("/api/sales/:id", async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  const parsed = salesOrderInput.safeParse(req.body);
  if (!id.success) return res.status(400).json({ error: "Invalid sales order id." });
  if (!parsed.success) return res.status(400).json({ error: "Enter an order number, date, customer, status, and at least one valid item line." });
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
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
        const match = await tx.customer.findUnique({ where: { companyId_name: { companyId: company.id, name } }, select: { id: true } });
        customerId = (match ?? await tx.customer.create({ data: { companyId: company.id, name }, select: { id: true } })).id;
      }
      return tx.salesOrder.update({ where: { id: existing.id }, data: { customerId, orderNumber: parsed.data.orderNumber, orderDate: new Date(`${parsed.data.orderDate}T00:00:00.000Z`), status: parsed.data.status, notes: parsed.data.notes || null, lines: { deleteMany: {}, create: parsed.data.lines.map((line) => ({ itemId: line.itemId, quantity: line.quantity, rate: line.rate, taxPercent: line.taxPercent, lineTotal: Math.round((line.quantity * line.rate * (1 + line.taxPercent / 100) + Number.EPSILON) * 100) / 100 })) } }, include: { customer: true, lines: { include: { item: true } } } });
    });
    res.json({ id: order.id, number: order.orderNumber, customer: order.customer.name, date: order.orderDate.toISOString().slice(0, 10), status: order.status, lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), total: Number(line.lineTotal) })), total: order.lines.reduce((sum, line) => sum + Number(line.lineTotal), 0) });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return res.status(409).json({ error: "This sales order number already exists for the company." });
    res.status(400).json({ error: error instanceof Error && error.message === "Select an active customer for this company." ? error.message : errorMessage(error) });
  }
});

app.get("/api/customers", async (_req, res) => {
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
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

app.post("/api/customers", async (req, res) => {
  const parsed = customerInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a customer name and at least one valid site." });
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.status(409).json({ error: "Create a company before adding customers." });
    const customer = await prisma.customer.create({ data: {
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
    res.status(201).json({ id: customer.id, name: customer.name, sites: customer.sites.map((site) => ({ id: site.id, siteCode: site.siteCode, siteName: site.siteName, siteType: site.siteType, isPrimary: site.isPrimary })) });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return res.status(409).json({ error: "A customer with this name or site code already exists." });
    res.status(400).json({ error: errorMessage(error) });
  }
});

app.post("/api/customers/:customerId/sites", async (req, res) => {
  const parsed = customerSiteInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid customer site code and name." });
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.status(409).json({ error: "Create a company before adding customer sites." });
    const customer = await prisma.customer.findFirst({ where: { id: req.params.customerId, companyId: company.id, isActive: true }, select: { id: true } });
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

app.get("/api/suppliers", async (_req, res) => {
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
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

app.post("/api/suppliers", async (req, res) => {
  const parsed = supplierInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a supplier name and at least one valid site." });
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.status(409).json({ error: "Create a company before adding suppliers." });
    const supplier = await prisma.supplier.create({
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
    res.status(201).json({
      id: supplier.id,
      name: supplier.name,
      sites: supplier.sites.map((site) => ({ id: site.id, siteCode: site.siteCode, siteName: site.siteName, siteType: site.siteType, isPrimary: site.isPrimary }))
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return res.status(409).json({ error: "A supplier with this name already exists for the company." });
    }
    res.status(400).json({ error: errorMessage(error) });
  }
});

app.post("/api/suppliers/:supplierId/sites", async (req, res) => {
  const parsed = siteInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid supplier site code and name." });
  try {
    const company = await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });
    if (!company) return res.status(409).json({ error: "Create a company before adding supplier sites." });
    const supplier = await prisma.supplier.findFirst({ where: { id: req.params.supplierId, companyId: company.id, isActive: true }, select: { id: true } });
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

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => console.log(`SmartBiz API listening on http://localhost:${port}`));
