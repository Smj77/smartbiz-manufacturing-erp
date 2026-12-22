-- Add supplier delivery/payment locations to an existing SmartBiz database.
-- This migration is additive and safe to rerun.
BEGIN;
CREATE TABLE IF NOT EXISTS supplier_sites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  site_code VARCHAR(40) NOT NULL,
  site_name VARCHAR(120) NOT NULL,
  site_type VARCHAR(20) NOT NULL DEFAULT 'PURCHASING' CHECK (site_type IN ('PURCHASING','PAYMENT','BOTH')),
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
  UNIQUE(supplier_id, site_code)
);

CREATE INDEX IF NOT EXISTS idx_supplier_sites_company_supplier ON supplier_sites(company_id, supplier_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_supplier_sites_one_primary ON supplier_sites(supplier_id) WHERE is_primary;
COMMIT;
