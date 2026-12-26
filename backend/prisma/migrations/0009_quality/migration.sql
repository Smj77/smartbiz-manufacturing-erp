BEGIN;
INSERT INTO permissions(company_id,module,action)
 SELECT id,'Quality','approve' FROM companies ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(company_id,role_id,permission_id)
 SELECT r.company_id,r.id,p.id FROM roles r JOIN permissions p USING(company_id)
 WHERE r.is_system AND r.name IN ('Company Admin','Super Admin')
 AND p.module='Quality' AND p.action='approve' ON CONFLICT DO NOTHING;
CREATE UNIQUE INDEX quality_disposition_once ON operating_events(company_id,(details->>'parent'))
 WHERE area='quality' AND action='Disposition';

CREATE VIEW quality_holds AS
 SELECT h.company_id,h.id,(h.details->>'item')::uuid item_id,(h.details->>'warehouse')::uuid warehouse_id,
 (h.details->>'lot')::varchar lot_code,(h.details->>'serial')::varchar serial_code,(h.details->>'expiry')::date expiry,
 (h.details->>'held')::numeric held
 FROM operating_events h
 WHERE h.area='quality' AND h.action='Quarantine'
 AND NOT EXISTS (SELECT FROM operating_events d WHERE d.company_id=h.company_id
 AND d.area='quality' AND d.action='Disposition' AND d.details->>'parent'=h.id::text);

CREATE OR REPLACE VIEW inventory_positions AS
WITH entries AS (
 SELECT company_id,item_id,warehouse_id,lot_code,serial_code,expiry,0::numeric AS on_hand,held,0::numeric AS project_held FROM quality_holds
 UNION ALL
 SELECT company_id,item_id,warehouse_id,lot_code,serial_code,expiry,quantity_delta AS on_hand,0::numeric AS held,0::numeric AS project_held
 FROM inventory_transactions
 UNION ALL
 SELECT company_id,item_id,warehouse_id,lot_code,serial_code,expiry,0,held,0 FROM inventory_operations WHERE held<>0
 UNION ALL
 SELECT company_id,item_id,warehouse_id,'','',NULL,0,0,reserved FROM project_cost_transactions WHERE reserved<>0 AND warehouse_id IS NOT NULL
)
SELECT company_id,item_id,warehouse_id,lot_code,serial_code,max(expiry) AS expiry,
 sum(on_hand) AS on_hand,sum(held) AS held,sum(project_held) AS project_held,
 sum(on_hand-held-project_held) AS available
FROM entries GROUP BY company_id,item_id,warehouse_id,lot_code,serial_code;
COMMIT;
