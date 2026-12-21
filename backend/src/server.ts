import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";

dotenv.config();

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_ORIGIN ?? "http://localhost:5173" }));
app.use(express.json());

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

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => console.log(`SmartBiz API listening on http://localhost:${port}`));
