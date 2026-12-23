BEGIN;
INSERT INTO document_types(code,title) VALUES ('PR','Purchase requisition'),('RFQ','Request for quotation'),('GRN','Goods receipt'),('PRT','Purchase return') ON CONFLICT DO NOTHING;
CREATE TABLE purchase_requests(
 id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), number text NOT NULL,
 item_id uuid NOT NULL REFERENCES items(id), quantity numeric(18,3) NOT NULL CHECK(quantity>0),
 required_on date NOT NULL, purpose text NOT NULL, actor uuid NOT NULL REFERENCES users(id),
 status text NOT NULL CHECK(status IN ('Submitted','Approved','Rejected','Quoted','Ordered')),
 reviewer uuid REFERENCES users(id), decision text, rfq text, order_id uuid UNIQUE REFERENCES purchase_orders(id),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(company_id,number), UNIQUE(company_id,rfq),
 UNIQUE(company_id,id), CHECK(actor IS DISTINCT FROM reviewer)
);
CREATE TABLE supplier_quotes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, request_id uuid NOT NULL,
 supplier_id uuid NOT NULL REFERENCES suppliers(id), reference text, rate numeric(18,4) CHECK(rate>0),
 tax numeric(6,3) CHECK(tax BETWEEN 0 AND 100), delivery date, selected boolean NOT NULL DEFAULT false,
 FOREIGN KEY(company_id,request_id) REFERENCES purchase_requests(company_id,id),
 UNIQUE(request_id,supplier_id), CHECK(NOT selected OR rate IS NOT NULL)
);
CREATE UNIQUE INDEX one_selected_quote ON supplier_quotes(request_id) WHERE selected;
CREATE TABLE purchase_returns(
 id uuid PRIMARY KEY,company_id uuid NOT NULL REFERENCES companies(id),number text NOT NULL,
 receipt_line uuid NOT NULL REFERENCES goods_receipt_lines(id),quantity numeric(18,3) NOT NULL CHECK(quantity>0),
 reason text NOT NULL,actor uuid NOT NULL REFERENCES users(id),created_at timestamptz DEFAULT now() NOT NULL,
 UNIQUE(company_id,number)
);
CREATE INDEX returns_receipt ON purchase_returns(company_id,receipt_line);
CREATE TABLE supplier_invoices(
 id uuid PRIMARY KEY,company_id uuid NOT NULL REFERENCES companies(id),supplier_id uuid NOT NULL REFERENCES suppliers(id),
 receipt_line uuid NOT NULL UNIQUE REFERENCES goods_receipt_lines(id),reference text NOT NULL,amount numeric(18,2) NOT NULL CHECK(amount>0),
 currency char(3) NOT NULL,due date NOT NULL,actor uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,supplier_id,reference),UNIQUE(company_id,id)
);
CREATE TABLE supplier_payments(
 id uuid PRIMARY KEY,company_id uuid NOT NULL,invoice_id uuid NOT NULL,reference text NOT NULL,amount numeric(18,2) NOT NULL CHECK(amount>0),
 actor uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(company_id,invoice_id) REFERENCES supplier_invoices(company_id,id),UNIQUE(company_id,reference)
);
CREATE INDEX payments_invoice ON supplier_payments(company_id,invoice_id);
CREATE TABLE procurement_actions(
 company_id uuid REFERENCES companies(id),request_key uuid NOT NULL,actor uuid NOT NULL REFERENCES users(id),payload text NOT NULL,result jsonb NOT NULL,
 PRIMARY KEY(company_id,request_key)
);
INSERT INTO permissions(company_id,module,action)
 SELECT c.id,a,'create' FROM companies c CROSS JOIN unnest(ARRAY['SupplierInvoices','SupplierPayments','PurchaseReceipts','PurchaseReturns']) a ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(company_id,role_id,permission_id)
 SELECT r.company_id,r.id,p.id FROM roles r JOIN permissions p USING(company_id)
 WHERE r.is_system AND r.name IN ('Company Admin','Super Admin') AND p.action='create' AND p.module IN ('SupplierInvoices','SupplierPayments','PurchaseReceipts','PurchaseReturns')
 ON CONFLICT DO NOTHING;
COMMIT;
