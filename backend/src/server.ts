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

const purchaseOrderInput = z.object({
  poNumber: z.string().trim().min(1).max(40),
  orderDate: z.string().date(),
  status: z.enum(["DRAFT", "ORDERED"]),
  supplierId: z.string().uuid().optional(),
  newSupplierName: z.string().trim().min(1).max(160).optional(),
  notes: z.string().trim().max(2000).optional(),
  lines: z.array(z.object({
    itemId: z.string().uuid(),
    quantity: z.number().finite().positive().max(999999999999),
    rate: z.number().finite().min(0).max(999999999999),
    taxPercent: z.number().finite().min(0).max(100)
  })).min(1).max(100).refine((lines) => new Set(lines.map((line) => line.itemId)).size === lines.length, "Each item can appear once per purchase order.")
}).refine((data) => Boolean(data.supplierId) !== Boolean(data.newSupplierName), "Select an existing supplier or enter a new supplier name.");

const optionalEmail = z.preprocess((value) => value === "" ? undefined : value, z.string().trim().email().max(160).optional());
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

app.get("/api/dashboard/summary", (_req, res) => {
  // Demo response until authentication and database-backed queries are implemented.
  res.json({
    todaySales: 24500,
    purchasesToday: 12800,
    lowStockItems: 4,
    openProductionOrders: 6,
    pendingCustomerDues: 78500
  });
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
    if (!company) return res.json({ companyName: null, suppliers: [], items: [] });
    const [suppliers, items] = await Promise.all([
      prisma.supplier.findMany({ where: { companyId: company.id, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      prisma.item.findMany({ where: { companyId: company.id, isActive: true }, include: { unit: true }, orderBy: { name: "asc" } })
    ]);
    res.json({
      companyName: company.name,
      suppliers,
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
      include: { supplier: true, lines: { include: { item: true } } }
    });
    if (!order) return res.status(404).json({ error: "Purchase order not found." });
    res.json({
      id: order.id,
      number: order.poNumber,
      supplierId: order.supplierId,
      supplier: order.supplier.name,
      date: order.orderDate.toISOString().slice(0, 10),
      status: order.status,
      notes: order.notes ?? "",
      lines: order.lines.map((line) => ({ itemId: line.itemId, code: line.item.itemCode, name: line.item.name, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), total: Number(line.lineTotal) })),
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

      return tx.purchaseOrder.create({
        data: {
          companyId: company.id,
          supplierId,
          poNumber: parsed.data.poNumber,
          orderDate: new Date(`${parsed.data.orderDate}T00:00:00.000Z`),
          status: parsed.data.status,
          notes: parsed.data.notes || null,
          lines: {
            create: parsed.data.lines.map((line) => ({
              itemId: line.itemId,
              quantity: line.quantity,
              rate: line.rate,
              taxPercent: line.taxPercent,
              lineTotal: Math.round((line.quantity * line.rate * (1 + line.taxPercent / 100) + Number.EPSILON) * 100) / 100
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
    const message = error instanceof Error && error.message === "Select an active supplier for this company."
      ? error.message
      : errorMessage(error);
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

      return tx.purchaseOrder.update({
        where: { id: existingOrder.id },
        data: {
          supplierId,
          poNumber: parsed.data.poNumber,
          orderDate: new Date(`${parsed.data.orderDate}T00:00:00.000Z`),
          status: parsed.data.status,
          notes: parsed.data.notes || null,
          lines: {
            deleteMany: {},
            create: parsed.data.lines.map((line) => ({
              itemId: line.itemId,
              quantity: line.quantity,
              rate: line.rate,
              taxPercent: line.taxPercent,
              lineTotal: Math.round((line.quantity * line.rate * (1 + line.taxPercent / 100) + Number.EPSILON) * 100) / 100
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
    const message = error instanceof Error && error.message === "Select an active supplier for this company."
      ? error.message
      : errorMessage(error);
    res.status(400).json({ error: message });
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
