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

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => console.log(`SmartBiz API listening on http://localhost:${port}`));
