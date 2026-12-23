# SmartBiz order documents

## Using the feature

Open a saved purchase or sales order and select **Documents**. The preview reads the last saved order, including when there are unsaved edits. Select **Generate PDF** once before downloading or printing. Allow pop-ups for print. The PDF viewer's print command is available if the browser suppresses the automatic print dialog.

**Settings → Document Templates & Numbering** holds independent company defaults for purchase and sales orders. Choose an existing accessible order to preview a change without issuing a document. The preview uses current details. Existing PDFs retain their original details. Logo uploads accept a PNG up to 64 KB and 1200 pixels per side.

New orders receive a permanent number on their first save, including drafts. The original order date and the company's fiscal start month determine the counter. Prefix or padding changes apply to future numbers and do not reset the counter. Existing order numbers stay unchanged. Use cancellation workflows instead of deleting numbered orders.

The first PDF generation for a non-draft order fixes the archive, including merchant and party information, terms and styling. Earlier changes to master data can affect orders that have never been generated. Drafts have watermarks. Regenerate after changing a draft. Cancelled records get a separate watermarked copy. Preserve database backups since PDF bytes, snapshots and checksums are stored in PostgreSQL.

## Deployment

1. Install locked dependencies with `npm ci` in backend and frontend. Use the existing SmartBiz PostgreSQL configuration. Apply the existing company, site, sales, purchase and administration schema upgrades first.
2. Back up the database. From backend run `node tests/db.cjs apply` to apply `database/add_document_management.sql` to the configured local database using psql. For remote databases use the deployment's secure SQL migration connection and the same SQL file. This migration is transactional and uses PostgreSQL 14+ trigger syntax. The project targets PostgreSQL 15+. Run the permission seed for new companies after provisioning their system roles.
3. Stop the API before running `npm run prisma:generate` on Windows. Build both packages with `npm run build`. Restart the API and frontend. Do not use Prisma db push to reconcile the partial ERP schema.
4. The renderer uses installed Microsoft Edge on Windows. For Linux install a matching Chromium runtime with its system libraries and fonts, set CHROMIUM_PATH to the executable, and run as a non-root user with Chromium sandbox support. Only two concurrent browser jobs per API process are allowed. No public PDF directory is needed.
5. Refresh the session after changing permissions. Company Admin and Super Admin receive six grants. Other roles require Purchase or Sales view plus Documents view, with generate, download and print separately assigned. Template and sequence managers also require Settings view. Template previews require access to the order and Documents view.

## Regression tests

Build the frontend first. From backend run `npm run test:documents` with PostgreSQL command-line tools on PATH and a local database role allowed to create test databases. The runner copies schema only, creates temporary test fixtures, exercises the API and Edge and drops its own temporary database. It does not send email or create orders on the configured database.

Phase 1 covers order documents only. Sales orders use the available customer address. There is no inferred shipping site or GST breakdown. Aggregate taxes follow saved order rates. Legacy totals are preserved with a reconciliation line when needed. These are not statutory tax invoices.
