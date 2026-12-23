BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS document_types (
 code text PRIMARY KEY, title text NOT NULL
);
INSERT INTO document_types VALUES ('PO','Purchase Order'),('SO','Sales Order') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS document_templates (
 company_id uuid NOT NULL REFERENCES companies(id), kind text NOT NULL REFERENCES document_types(code),
 version integer NOT NULL DEFAULT 1, config jsonb NOT NULL, PRIMARY KEY(company_id,kind)
);
CREATE TABLE IF NOT EXISTS document_sequences (
 company_id uuid NOT NULL REFERENCES companies(id), kind text NOT NULL REFERENCES document_types(code),
 fiscal_year integer NOT NULL, last_value bigint NOT NULL CHECK(last_value>0),
 PRIMARY KEY(company_id,kind,fiscal_year)
);
CREATE TABLE IF NOT EXISTS generated_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id),
 kind text NOT NULL REFERENCES document_types(code), source_id uuid NOT NULL, number varchar(40) NOT NULL,
 status text NOT NULL, template_version integer NOT NULL, snapshot jsonb NOT NULL,
 html text NOT NULL, pdf bytea NOT NULL, checksum text NOT NULL,
 generated_by uuid NOT NULL, generated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(generated_by,company_id) REFERENCES users(id,company_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_issued_document ON generated_documents(company_id,kind,source_id)
 WHERE status NOT IN ('DRAFT','CANCELLED');
CREATE UNIQUE INDEX IF NOT EXISTS one_cancelled_document ON generated_documents(company_id,kind,source_id) WHERE status='CANCELLED';
CREATE INDEX IF NOT EXISTS document_lookup ON generated_documents(company_id,kind,source_id,generated_at);
CREATE OR REPLACE FUNCTION protect_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Generated documents are immutable';
END $$;
CREATE OR REPLACE TRIGGER document_immutable BEFORE UPDATE OR DELETE ON generated_documents
 FOR EACH ROW EXECUTE FUNCTION protect_document();
CREATE OR REPLACE FUNCTION preserve_order_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR to_jsonb(OLD)->>TG_ARGV[0] IS DISTINCT FROM to_jsonb(NEW)->>TG_ARGV[0]
 OR OLD.company_id IS DISTINCT FROM NEW.company_id THEN
   RAISE EXCEPTION 'Order numbers are permanent. Cancel instead.';
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER permanent_po BEFORE UPDATE OF po_number,company_id OR DELETE ON purchase_orders
 FOR EACH ROW EXECUTE FUNCTION preserve_order_number('po_number');
CREATE OR REPLACE TRIGGER permanent_so BEFORE UPDATE OF order_number,company_id OR DELETE ON sales_orders
 FOR EACH ROW EXECUTE FUNCTION preserve_order_number('order_number');

-- Existing project installations already include document permissions.
DO $guard$
BEGIN
IF to_regclass('public.project_proposals') IS NULL THEN
ALTER TABLE permissions DROP CONSTRAINT IF EXISTS permissions_action_check;
ALTER TABLE permissions ADD CONSTRAINT permissions_action_check CHECK (
 action IN ('view','create','edit','delete','approve','export') OR
 (module='Documents' AND action IN ('generate','download','print')) OR
 (module IN ('DocumentTemplates','DocumentSequences') AND action='manage'));
END IF;
END $guard$;
INSERT INTO permissions(company_id,module,action)
 SELECT c.id,v.m,v.a FROM companies c CROSS JOIN (VALUES
 ('Documents','view'),('Documents','generate'),('Documents','download'),('Documents','print'),
 ('DocumentTemplates','manage'),('DocumentSequences','manage')) v(m,a) ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(company_id,role_id,permission_id)
 SELECT r.company_id,r.id,p.id FROM roles r JOIN permissions p USING(company_id)
 WHERE r.is_system AND r.name IN ('Super Admin','Company Admin')
 AND p.module IN ('Documents','DocumentTemplates','DocumentSequences') ON CONFLICT DO NOTHING;
COMMIT;
