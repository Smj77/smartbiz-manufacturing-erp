-- Starter company, units, and warehouse for a fresh SmartBiz database.
-- Safe to run more than once.
INSERT INTO companies (name)
SELECT 'General Manufacturing'
WHERE NOT EXISTS (SELECT 1 FROM companies);

INSERT INTO units (company_id, code, name)
SELECT company.id, unit.code, unit.name
FROM (SELECT id FROM companies ORDER BY created_at, id LIMIT 1) AS company
CROSS JOIN (VALUES ('KG', 'Kilogram'), ('LTR', 'Litre'), ('PCS', 'Pieces')) AS unit(code, name)
WHERE TRUE
ON CONFLICT (company_id, code) DO NOTHING;

INSERT INTO warehouses (company_id, name, is_default)
SELECT company.id, 'Main Warehouse', TRUE
FROM (SELECT id FROM companies ORDER BY created_at, id LIMIT 1) AS company
WHERE NOT EXISTS (
  SELECT 1 FROM warehouses warehouse
  WHERE warehouse.company_id = company.id AND warehouse.name = 'Main Warehouse'
);
