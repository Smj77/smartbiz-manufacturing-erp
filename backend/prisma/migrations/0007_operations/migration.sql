BEGIN;
CREATE TABLE operating_events (
 id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id),
 area text NOT NULL CHECK(area IN ('production','sales','quality','maintenance','finance')),
 action text NOT NULL, reference varchar(80) NOT NULL, request_hash char(64) NOT NULL, details jsonb NOT NULL,
 actor uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,area,action,reference)
);
CREATE INDEX operating_history ON operating_events(company_id,area,created_at);
CREATE INDEX operating_parent ON operating_events(company_id,area,(details->>'parent'));
CREATE UNIQUE INDEX one_sales_dispatch ON operating_events(company_id,(details->>'order')) WHERE area='sales' AND action='Dispatch';
CREATE INDEX operating_links ON operating_events(company_id,(details->>'parent'),action);
INSERT INTO permissions(company_id,module,action)
 SELECT c.id,m,a FROM companies c CROSS JOIN unnest(ARRAY['Quality','Maintenance','Production','Journals','SalesFulfillment']) m
 CROSS JOIN unnest(ARRAY['view','create','export']) a ON CONFLICT DO NOTHING;
INSERT INTO permissions(company_id,module,action) SELECT id,'Production','approve' FROM companies ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(company_id,role_id,permission_id)
 SELECT r.company_id,r.id,p.id FROM roles r JOIN permissions p USING(company_id)
 WHERE r.is_system AND r.name IN ('Company Admin','Super Admin') AND
 ((p.module IN ('Quality','Maintenance','Production','Journals','SalesFulfillment') AND p.action IN ('view','create','export'))
 OR (p.module='Production' AND p.action='approve')) ON CONFLICT DO NOTHING;
COMMIT;
