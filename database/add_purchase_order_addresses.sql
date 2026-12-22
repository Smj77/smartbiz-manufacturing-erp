-- Store ship-to and bill-to address snapshots on purchase orders.
-- Existing purchase orders are preserved; the new address fields are optional.
BEGIN;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ship_to_name VARCHAR(160);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ship_to_contact VARCHAR(120);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ship_to_phone VARCHAR(30);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ship_to_address TEXT;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ship_to_city VARCHAR(80);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ship_to_state VARCHAR(80);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ship_to_postal_code VARCHAR(12);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ship_to_country VARCHAR(80);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS bill_to_name VARCHAR(160);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS bill_to_gstin VARCHAR(15);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS bill_to_email VARCHAR(160);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS bill_to_address TEXT;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS bill_to_city VARCHAR(80);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS bill_to_state VARCHAR(80);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS bill_to_postal_code VARCHAR(12);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS bill_to_country VARCHAR(80);
COMMIT;
