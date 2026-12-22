-- Add customer delivery, sales, billing, and payment locations safely.
-- Existing customer records are not modified.
BEGIN;
CREATE TABLE IF NOT EXISTS customer_sites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  site_code VARCHAR(40) NOT NULL,
  site_name VARCHAR(120) NOT NULL,
  site_type VARCHAR(20) NOT NULL DEFAULT 'SALES' CHECK (site_type IN ('SALES','DELIVERY','BILLING','BOTH')),
  contact_person VARCHAR(120),
  phone VARCHAR(30),
  email VARCHAR(160),
  gstin VARCHAR(15),
  address TEXT,
  city VARCHAR(80),
  state VARCHAR(80),
  postal_code VARCHAR(12),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(customer_id, site_code)
);

CREATE INDEX IF NOT EXISTS idx_customer_sites_company_customer ON customer_sites(company_id, customer_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_sites_one_primary ON customer_sites(customer_id) WHERE is_primary;
COMMIT;
