# SmartBiz Project Management · Phase 1

## First use

Refresh the browser after a permission change. Open **Project Management → Configuration** or **Settings → Project Management Configuration** with a Company Admin or Super Admin account.

1. Review departments, priorities, project types, cost categories, numbering prefixes, report text and the default annual discount rate. Existing company settings determine the financial year and currency. Reports reuse the purchase order logo.
2. Use **Settings → Users** to assign active users the appropriate roles. The migration adds editable Project Administrator, Project Manager, Project Planner, Project Finance Manager, Project Approver, Project Team Member and Project Viewer templates for existing companies. Check grants before assigning. Membership grants scoped project access. The Projects all permission broadens access to all projects in the authenticated company. Finance permits proposal details and investment values. Configure is independent of the general Settings screen.
3. Add approval rules. The first matching rule wins. Blank filters match all. Minimum and maximum are inclusive in company currency. Use a fallback last if required. Add stages in decision order. Each role requires an active assignee with Projects view, finance and approve. Separate approval excludes the requester, submitter and previous approvers. Leave this option selected for independent review. No organization-specific thresholds or approvers are configured automatically.
4. Choose **New proposal**. Save a draft with a name and date. Fill out the eight steps. Upload private PDF, JPEG or PNG evidence up to 5 MB per file and 30 files per proposal. The server checks size, signature and extension. Files are downloaded as attachments. This release does not include malware scanning.
5. Review the proposal, then submit. The inbox and bell reflect pending roles. Refresh the inbox after role or workflow changes. Submitted stages use frozen rules. Where an approver becomes inactive, assign another eligible person to the same role. A return requires a comment. Saving changes to a returned proposal starts another revision and carries forward earlier files.
6. Final approval generates the approval PDF in the approval transaction. A rendering failure rolls the decision back. In **Reports**, select the proposal, revision and report. Print through the PDF viewer. Excel schedules contain the investment estimate, annual assumptions and cash flows. The primary approved PDF is stored verbatim. Other report views are rendered on demand from the revision.
7. Open the approved proposal and choose **Create project** once. In **Project Master**, review details, change membership and record permitted status transitions with reasons. Project investment is the proposal estimate. Operating budget, task progress, costs, commitments and closure are later phases.

## Calculation conventions

- Quantity times unit rate is rounded to two decimal places per estimate line before summation. Enter contingency as its own category. Investment is the period-zero outflow.
- Estimated annual net benefit = incremental revenue + savings − incremental operating cost. No supplied benefits gives N/A. If at least one value is entered, other blank components are zero.
- Simple annual ROI = annual net benefit / investment × 100. Uniform payback = investment / positive annual net benefit. With yearly flows, payback uses the first cumulative recovery and a proportional fraction of the recovery year.
- Each annual flow is an end-of-year net increment. NPV = −investment + sum of flow[t] / (1 + annual discount percent / 100)^t, starting at t=1. IRR uses bisection for conventional flows. Negative subsequent flows are flagged for review instead of selecting a potentially ambiguous root. Results are estimates. Durations include both dates.
- No project cost or commitment is posted in Phase 1. For future procurement, confirmed project purchases reserve budget. Direct accepted receipts relieve commitments and recognize cost. Stocked material recognizes at issue. Matched invoices post eligible differences only. Payments do not create a second project cost. Reversals must reference original postings.

## Maintenance

The verified pre-project schema was captured as 0000_smartbiz. Existing installations must be backed up and compared with that baseline before marking it applied. The configured local database has already been migrated. Do not reset it or run db push. The current schema contains unmanaged inventory and production tables, cross-company foreign keys, partial indexes and protective triggers. Preserve them in future reviewed SQL migrations. The baseline contains schema only, so independent new installations also need SmartBiz company, document type, role and permission provisioning.

Build frontend and backend with npm run build in their respective folders. In backend run prisma validate via the local CLI and npm run test:projects plus npm run test:documents. Set PROJECT_BROWSER=1 to include the project browser smoke test. Tests use local PostgreSQL command-line tools and disposable databases. Never point test fixtures at an existing business database. Use the same Chromium runtime as the order documents feature. ExcelJS is used only to write server-generated schedules.
