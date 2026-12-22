-- Add database-backed sales orders to an existing SmartBiz database.
-- This migration only creates new tables and an index.
BEGIN;
CREATE TABLE IF NOT EXISTS sales_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  customer_id UUID NOT NULL REFERENCES customers(id),
  order_number VARCHAR(40) NOT NULL,
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ORDERED','CANCELLED')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id, order_number)
);

CREATE TABLE IF NOT EXISTS sales_order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_order_id UUID NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES items(id),
  quantity NUMERIC(18,3) NOT NULL CHECK (quantity > 0),
  rate NUMERIC(18,4) NOT NULL CHECK (rate >= 0),
  tax_percent NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (tax_percent BETWEEN 0 AND 100),
  line_total NUMERIC(18,2) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sales_company_date ON sales_orders(company_id, order_date);
COMMIT;
