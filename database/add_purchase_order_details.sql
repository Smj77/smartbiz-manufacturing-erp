-- Add common procurement header, delivery, and line pricing details.
-- Existing purchase orders and order lines are retained; new fields receive safe defaults.
BEGIN;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS supplier_site_id UUID REFERENCES supplier_sites(id) ON DELETE SET NULL;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS expected_date DATE;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS buyer_name VARCHAR(120);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS vendor_reference VARCHAR(80);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS currency_code CHAR(3) NOT NULL DEFAULT 'INR';
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS payment_terms VARCHAR(80);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS delivery_terms VARCHAR(80);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS shipping_method VARCHAR(80);

ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100);
ALTER TABLE purchase_order_lines ADD COLUMN IF NOT EXISTS expected_date DATE;
COMMIT;
