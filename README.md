# SmartBiz Manufacturing ERP — Starter v0.1

A lightweight, multi-company manufacturing ERP starter for Indian MSMEs.

## Stack
- Frontend: React + TypeScript + Vite + Material UI
- Backend: Node.js + Express + TypeScript
- Database: PostgreSQL
- ORM: Prisma

## Project structure
- `database/schema.sql` — initial PostgreSQL schema
- `backend/` — Express API starter and Prisma schema
- `frontend/` — responsive React dashboard and item master starter

## Prerequisites
- Node.js 20+
- PostgreSQL 15+
- npm

## 1. Database
Create a PostgreSQL database named `smartbiz_erp`, then run:

```bash
psql -d smartbiz_erp -f database/schema.sql
psql -d smartbiz_erp -f database/seed.sql
```

Alternatively, configure Prisma in `backend/.env` and use Prisma migrations.

## 2. Backend
```bash
cd backend
cp .env.example .env
npm install
npm run dev
```
Backend runs on `http://localhost:4000`. Health check: `GET /api/health`.

## 3. Frontend
In another terminal:
```bash
cd frontend
npm install
npm run dev
```
Open the Vite URL shown in the terminal.

## Important
This is a development starter, not production-ready software. Authentication, authorization, GST compliance, invoice numbering rules, audit controls, backups, and security hardening must be completed and tested before real business use. The sample UI currently uses demo data.
