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

## Enterprise navigation

React Router owns client URLs. Serve frontend/dist with a fallback to index.html for browser navigation, including nested paths. Route /api requests to Express first and preserve actual missing asset and API errors. Vite development mode already handles SPA navigation.

The ordered groups and screens in frontend/src/navigation/registry.ts define searchable destinations, aliases, permissions, and project links. The sidebar omits unavailable groups and parents without visible children. Project planning links without an ID open the authorized project list. Reports reuse the project report screens. The root opens the first permitted destination. Unknown and forbidden paths use the same unavailable screen.

Express remains authoritative on every protected request. The UI obtains roles and permissions at login and on startup, and checks for changed grants on window focus. Role changes take effect at the API on the next request. Refresh an open tab to immediately rebuild its navigation. The UI also rechecks the profile every 60 seconds. Changed grants or enabled modules trigger a page reload. Save drafts before changing access.

From backend, run `node --import tsx tests/navigation.ts` for registry checks. After building the frontend, run `npm run test:documents` and `npm run test:projects` with PROJECT_BROWSER=1 for the isolated database and Edge workflows. The suites require access to a local PostgreSQL server with permission to create disposable test databases.

## Company module configuration

Open Settings and Administration > Module Configuration as a built-in Company Admin or Super Admin with Settings:view. Changes also require Settings:edit. Procurement, Sales, Projects and the Inventory, Production and Finance dashboards start enabled where entitled. Quality and Maintenance remain planned. Authentication, Settings, Dashboard, Master Data and the report catalog are protected. Reports require access to their source.

The server reads SMARTBIZ_MODULE_ENTITLEMENTS as an optional JSON object. Keys are company UUIDs or a wildcard default. Values are arrays containing permitted optional module keys. For example, {"*":["sales","procurement"],"00000000-0000-0000-0000-000000000001":["projects"]} permits only projects for the example company. A company entry replaces the default. Without the variable all implemented optional modules are entitled. An invalid policy or unmatched company without a default denies all optional modules. Set the variable only in the server deployment environment and restart the backend after changes. Company admins cannot edit entitlements.

Module state is stored in application_settings under modules by company and module key. Saving serializes changes per company, checks versions and writes audit_logs in the same transaction. The page shows the latest 50 events. Navigation preferences use category navigation and the authenticated user ID under the same company. Both categories are isolated from ordinary application settings. No migration or initial seed is needed.

Disabled modules retain records. API access is evaluated at the start of each authenticated request. Already accepted operations may finish. Administrators with the original source view grant can inspect the latest 100 record identifiers, dates and statuses for a disabled, still-entitled module. Projects additionally require membership or Projects:all. This archive has no financial details, exports, posting or editing. Re-enable the module to resume processing.

Project procurement requires both modules and the applicable purchase and project grants. Disabling either suspends linked purchasing without deleting commitments or reversing ledger entries. Shared inventory and expense services remain available to existing authorized workflows. Disabling the Inventory or Finance dashboard does not deactivate the shared ledger or project expense processing.

## Module dashboards

Open Purchase Dashboard (/procurement), Sales Dashboard (/sales/dashboard), Inventory Dashboard (/inventory), Production Dashboard (/production), Finance Dashboard (/finance) or Project Dashboard (/projects). The legacy /sales link still opens Sales Orders. Platform allowlists must include inventory, production and finance for their respective dashboards. Production also depends on Inventory. View permissions use Purchase, Sales, Inventory, Production, Expenses and Projects respectively. Each dashboard reads current company data, and quick links require the destination grants.

Order summaries count all statuses. Month-to-date order values use the company business date, exclude cancelled and draft orders and separate purchase currencies. They represent orders rather than settlements. Overdue purchases use the order header expected date. The inventory dashboard counts active items across warehouses, shows positive low balances separately from zero or negative balances and uses each movement's own unit. Production alerts cover released and in-progress orders past their planned end date.

Finance shows recorded operational expenses only. Project expenses require project finance and costing access plus project membership or Projects:all. Full reversals reduce the original entry in its original period. Project budget totals use the latest approved version per authorized project. Project actuals and commitments sum signed ledger amounts separately by currency. Dashboard reads do not post transactions.

## Master Data release

Use /masters/categories, /masters/units, /masters/warehouses, /masters/departments, /masters/employees, /masters/resources, /masters/tax-codes and /masters/payment-terms alongside the existing items, suppliers and customers. The new directories use Masters:view, Masters:create and Masters:edit. Changes write company audit events. A stale edit is rejected and must be refreshed.

- Categories use the existing item_categories table. New items can be classified at creation. Changing a category on the item list saves immediately and does not post stock.
- Unit codes are stable and precision is locked once the unit has items. Precision is descriptive and existing transaction quantity rules still apply.
- The first warehouse becomes the default. Select a new default on another warehouse to replace it. The default is shared with application settings, opening stock and purchase entry. Existing movements retain their warehouse.
- Departments use the versioned project configuration. Adding a department also requires Projects:configure. Maintain existing names through Project Configuration. Employees must be reassigned before a department is removed.
- Employee and resource screens require a built-in administrator with Settings:view. Employees can link to an existing company login without changing it. Each employee can have one employee resource. Inactivate that resource before inactivating the employee. These are operational directories. Scheduling, payroll and login management are separate workflows.
- Tax code rates and payment terms are company presets. Active choices appear as suggestions in the existing order fields. Orders retain their own rate and payment term text. Credit days do not generate payable dates, and the presets do not calculate statutory tax eligibility.

### Deployment

The existing item category table and items.category_id are now mapped in Prisma. Migration 0004_workforce only adds employees and resources. Review the database backup and migration status before deployment. On Windows stop the backend using the Prisma engine before running npm run prisma:generate from backend. Deploy reviewed migrations with npx prisma migrate deploy against the intended database and rebuild both applications. The workforce screens are hidden until both tables are present. Do not reset or db push an existing installation.

The test:projects suite applies the migration chain to a disposable database. test:documents exercises master APIs, browser forms and stock invariants in a separate disposable database.

## Procurement release (0005_procurement)

Deploy the SQL migration through Prisma after reviewing a backup. The procurement expansion only appears after the procurement_actions table exists, the company has Procurement enabled and the user has Purchase:view. Existing purchase orders and the original purchasing dashboard remain available before migration. These sourcing, receipt and settlement extensions are SQL-managed alongside the inventory tables. Use the migration chain, never db push.

1. Submit one material per requisition. A different user with Purchase:approve must accept or reject it with a reason. Purchase:create permits submission, creating an internal RFQ for one or more active suppliers and recording an offer per invitation. No vendor communications are sent.
2. Compare tax-inclusive totals in company currency and promised delivery dates. Selecting a quotation requires both Purchase:approve and Purchase:create. It closes the RFQ and creates one draft in the existing purchase order system. Review and confirm in Purchase Orders under the existing editing permissions. Quotation selection preserves the original offer even if the draft subsequently changes.
3. Receive company-currency stock against one unallocated line per GRN. Use Project Procurement for allocated quantities. A legacy receipt without an attributable ledger source requires reconciliation before further general receipts. Replacement returns reduce available stock, preserve project reservations and reopen the general order balance. Post returns before invoice matching.
4. Match a supplier invoice to one general receipt at net received quantity, PO rate, discount and tax. Use a unique supplier invoice number. Record completed partial or full payments against the outstanding balance using unique company payment references. No banking instructions, statutory accounting, credit notes or external transfers are generated.
5. Purchase Reports and the central report catalog use one report. Purchase:export enables print and workbook export. Excel includes all eligible records regardless of the on-screen filter. Financial sheets are limited to the corresponding roles.

The migration provisions PurchaseReceipts:create, PurchaseReturns:create, SupplierInvoices:create and SupplierPayments:create for existing companies and grants them to built-in Company Admin and Super Admin roles. Provision these permissions for any new company too. Assign custom roles individually. Stock postings also require Inventory:view and Inventory:create. General receipt and return postings reuse the project inventory posting service and the same GRN number series. New commands include an actor-bound retry key, run within a database transaction and write audit history.
