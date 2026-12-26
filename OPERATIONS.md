# Operations rollout

This version requires migrations through 0010_serial_returns. Migration 0007 adds company-scoped event records and role grants. Run the backend and frontend from the same revision. The session exposes operationsReady and hides the screens while the migration is missing. Refresh the session after deployment.

## What operators can do

| Phase | Screen | Workflow and limits |
| --- | --- | --- |
| 7 | Production → Production Orders & BOM | Plan a batch with a dated order, routing notes and total component quantities. Each plan creates a BOM version. Release, issue, then finish. Backflush issues at completion. Good quantity equals processed output less rejects and wastage. Material cost uses standard cost at issue. Cancel before issue. |
| 8 | Sales → Dispatch & Billing | Record a standalone quotation. Dispatch selected quantities from one store per shipment, then return the shipment in full or invoice it. Record partial collections against the invoice. The register shows the included tax calculated from order rates and each outstanding amount. PDF downloads cover quotations, delivery challans and internal billing summaries. |
| 9 | Quality Management → Inspections & Corrections | Record incoming, in-process and final checks by item and batch reference. Log corrective action for failed checks. Another user verifies completion. Inspections do not automatically block stock. |
| 10 | Maintenance → Equipment & Service | Register equipment, schedule work or record a breakdown. Issue spares before recording technician and service details. |
| 11 | Finance → Journal & Trial Balance | Post one debit and one credit for an equal amount in company currency. An expense also creates an operational expense. Account classes are fixed after first use. The trial balance, profit and loss summary and balance sheet include manual entries from this screen only. |
| 12 | Reports → Operations Summary | Review all-time counts, open work, invoice totals and unpaid amounts for authorized modules. Open a source screen to search activity, filter by UTC posting date and download filtered CSV. |
| 13 | Release checks | Build both applications and exercise migration, navigation, database, stock, permission, browser, document and backup tests in disposable databases. |

Use a distinct reference per action within each module. Retry the same request with the same request UUID. Posting is transactional. Stock actions use untracked, unreserved quantities. A tracked balance cannot cover a shortfall. Use company base units and currency. The posting history has no edit or delete command.

## Phase 14 - Partial production and dispatch

- In Production, select Finish and enter the quantity processed in this run, including rejects and waste. The screen defaults to the unfinished balance. Manual issue moves the full material requirement once. Each finish consumes its share. Backflush issues only the incremental material required for that run, rounding cumulative demand to three decimal places. The last run clears the remaining demand. An order stays in progress until all units are processed.
- In Dispatch, select a confirmed order. Each line defaults to its remaining quantity. Enter zero to skip a line. Use a new dispatch reference for each shipment. Each has its own delivery challan, stock movements and billing record. Tax and line totals are calculated from cumulative quantities to preserve order totals across shipments.
- Each unbilled shipment can be returned once in full. Returned quantities do not reopen demand. Use a new sales order for replacements. Pre-upgrade dispatches count as complete, and their returns retain the original order reference.
- Deploy migration 0008 and matching builds together while writes are paused. It replaces the one-dispatch index with a history index and balance view. After split shipments exist, preserve their history and use a forward fix instead of restoring the old unique index or running the old writer.

## Phase 15 - Quality holds

1. Choose Quarantine to record a stock inspection and hold a specific available quantity. Select a warehouse position, including lot, expiry and serial when present. The reference serves as the inspection number and identifies a failed inspection as a nonconformance. Inspect remains available for record-only checks.
2. Inventory includes the quantity in held stock. The physical on-hand balance does not change. Existing reservations cannot be quarantined. The open queue shows pending approvals and failed checks.
3. For failed material, record the root cause, corrective action and prevention plan in Correct. Another user with Quality approval verifies the correction. Release requires verification and a reviewer independent of both the inspector and the person who entered the correction.
4. Use Disposition to release the whole hold or scrap failed or expired goods. A passing inspection still requires independent release. Expired stock cannot be released. Scrap deducts inventory through a stock adjustment linked to the quarantine reference. Disposition cannot be undone in this screen.
5. Clear open holds before disabling Quality or Inventory. Do not roll back to a writer that ignores quality holds.

Migration 0009 grants Quality approve to existing built-in Company Admin and Super Admin roles. Quarantine and Disposition require Quality view and create plus Inventory view and create. Verify and Disposition also require Quality approve. Use two distinct users for the review workflow.

## Phase 16 - Manufacturing planning

In Production Orders & BOM, create a plan as usual. Material requirements groups unissued demand by material and planned start date. It allocates available untracked stock to earlier dates first. The shortage is the additional quantity needed on that date. Inventory view access is required. This projection pools warehouses, excludes future receipts and creates no reservations. Check the issuing warehouse before posting.

1. Register each work centre with its daily capacity in minutes. Create reusable route steps with a fixed duration per job.
2. Add job cards to a draft plan in execution order. Choose a step, date and operator or team. Dates must stay within the plan and cannot move backwards. The capacity chart includes completed work. Cancelling an unstarted order frees its bookings.
3. Release locks the route. Issue materials according to company policy. Use Complete job in sequence to record actual minutes and notes. Finish becomes available for posting once all scheduled cards are complete. Plans without cards retain the original workflow.

Capacity uses scheduled minutes per calendar day. Actual minutes are recorded separately. The operator field is a label and the activity history identifies the signed-in user. Production create access is required to schedule and complete work. Deploy matching builds together since older servers do not enforce job completion.

## Phase 17 - Traceability

Pick one stock position per component or shipment line from the issuing warehouse. Leave the selection blank to use untracked stock. For backflush, pick components on Finish. Enter an optional output lot, serial and expiry on Finish. A serial represents one piece. Split shipments or backflush completions to consume multiple positions. A full return restores the shipment's tracking codes.

In Inventory ledger, Lots or Serials, scan with a keyboard scanner or enter an exact code. Forward tracing follows production batches to outputs and sales. Reverse tracing follows batches back to inputs. All matching items are included when codes overlap. Results show potential batch relationships, including all partial completions. Tracing stops at untracked stock. MRP still forecasts using untracked stock only.

## Finance, sales, maintenance and subcontracting

- The trial balance now derives receivables, output GST, sales and bank receipts from all stored invoices, credit notes and collections. Review existing manual entries for double counting before upgrade. The ledger treats sales tax as output GST and collections as bank deposits. Net income includes recorded revenue and manual journal expenses. It excludes unposted costs and is not a statutory profit statement.
- Use a unique bank statement reference to match an exact receipt. Reconcile GST compares an entered monthly output tax total to the books at posting time. Repeat after corrections. No portal submission, bank feed or input tax matching is performed.
- A company administrator with journal creation access can close through a past fiscal year end after matching bank receipts. Review balances first. Close locks earlier operations journal and expense dates and carries cumulative earnings into equity. It does not lock separate procurement or project records.
- Create a lead, then quote using the same customer name. Convert a valid quote into one draft sales order with a matching customer and tax-inclusive line total. Review in Sales before confirmation. Admins can set a customer limit and issue proportional credit notes up to the outstanding amount. Dispatch checks opening balance and unreturned shipments less payments and credits.
- On equipment schedules, enter a repeat interval in days. Completing service generates the next due date from the last scheduled date. Record downtime in minutes. Search by equipment reference for history.
- In Production, Job work sends one material to an active supplier. Vendor consumption records usage and Vendor return restores unused material at issue cost. The outstanding balance must reach zero to reconcile the order. Record finished goods receipts separately.

## Permissions

Migration 0007 assigns view, create and export for Production, SalesFulfillment, Quality, Maintenance and Journals to existing built-in Company Admin and Super Admin roles, plus Production approve. Review those grants before rollout. New tenants need corresponding grants provisioned. Check SMARTBIZ_MODULE_ENTITLEMENTS if configured.

- Sales fulfillment also requires Sales view. Sales PDFs require SalesFulfillment export and Documents download.
- Stock posting requires Inventory view and create and an enabled Inventory module.
- If production approval is required, another user with Production create and approve must release the batch.
- The report filters by enabled modules and source view grants. CSV buttons require the corresponding export grant.

## Release procedure

1. Confirm the target company, grants and database. Take a fresh protected backup of the database and application files. Rehearse restore in isolation. The database test covers fixture records only.
2. From the repository root, run the checks below with local PostgreSQL test database privileges, the backend environment configured and Edge or CHROMIUM_PATH available.

```powershell
npm.cmd --prefix backend run build
npm.cmd --prefix frontend run build
Set-Location backend
node --import tsx tests/navigation.ts
npm.cmd run test:projects
npm.cmd run test:documents
```

3. In staging, from backend, check migration history with `npx prisma migrate status`. Apply pending migrations with `npx prisma migrate deploy`. Verify the history, deploy matching builds and sign in again. Confirm role isolation, a complete test batch and a sales return before live use.
4. If rollout fails, stop new postings, preserve the event history and revert the application builds. Keep the additive tables for reconciliation. Restore the pre-release database only after accounting for intervening transactions.

## Remaining release work

- Production still needs labor and overhead allocation.
- Sales needs partial shipment returns and statutory invoice handling. Review applicable tax treatment before using billing data externally.
- Quality holds are initiated manually. Finance still needs reviewed reversal workflows and integration with purchasing and payroll.
- Reporting needs server-side pagination and load testing. Complete deployment-specific security review, backup scheduling, recovery objectives, staging acceptance and live rollout separately.
