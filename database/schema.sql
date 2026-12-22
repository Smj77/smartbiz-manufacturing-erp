-- SmartBiz Manufacturing ERP: initial PostgreSQL schema
-- PostgreSQL 15+
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(160) NOT NULL,
  legal_name VARCHAR(200),
  gstin VARCHAR(15),
  email VARCHAR(160),
  phone VARCHAR(30),
  address TEXT,
  state_code VARCHAR(2),
  currency_code CHAR(3) NOT NULL DEFAULT 'INR',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL,
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id, email)
);

CREATE TABLE roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  name VARCHAR(60) NOT NULL,
  UNIQUE(company_id, name)
);

CREATE TABLE user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id, role_id)
);

CREATE TABLE units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  code VARCHAR(12) NOT NULL,
  name VARCHAR(50) NOT NULL,
  decimal_places SMALLINT NOT NULL DEFAULT 3 CHECK (decimal_places BETWEEN 0 AND 6),
  UNIQUE(company_id, code)
);

CREATE TABLE item_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  name VARCHAR(100) NOT NULL,
  UNIQUE(company_id, name)
);

CREATE TABLE items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  category_id UUID REFERENCES item_categories(id),
  unit_id UUID NOT NULL REFERENCES units(id),
  item_code VARCHAR(50) NOT NULL,
  name VARCHAR(160) NOT NULL,
  item_type VARCHAR(20) NOT NULL CHECK (item_type IN ('RAW_MATERIAL','FINISHED_GOOD','SEMI_FINISHED','CONSUMABLE')),
  minimum_stock NUMERIC(18,3) NOT NULL DEFAULT 0 CHECK (minimum_stock >= 0),
  standard_cost NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (standard_cost >= 0),
  selling_price NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id, item_code)
);

CREATE TABLE suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  name VARCHAR(160) NOT NULL,
  contact_person VARCHAR(120),
  phone VARCHAR(30),
  email VARCHAR(160),
  gstin VARCHAR(15),
  address TEXT,
  opening_balance NUMERIC(18,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id, name)
);

CREATE TABLE supplier_sites (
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

CREATE INDEX idx_supplier_sites_company_supplier ON supplier_sites(company_id, supplier_id);
CREATE UNIQUE INDEX idx_supplier_sites_one_primary ON supplier_sites(supplier_id) WHERE is_primary;

CREATE TABLE customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  name VARCHAR(160) NOT NULL,
  contact_person VARCHAR(120),
  phone VARCHAR(30),
  email VARCHAR(160),
  gstin VARCHAR(15),
  address TEXT,
  opening_balance NUMERIC(18,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id, name)
);

CREATE TABLE customer_sites (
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

CREATE INDEX idx_customer_sites_company_customer ON customer_sites(company_id, customer_id);
CREATE UNIQUE INDEX idx_customer_sites_one_primary ON customer_sites(customer_id) WHERE is_primary;

CREATE TABLE warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  name VARCHAR(100) NOT NULL,
  location TEXT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE(company_id, name)
);

CREATE TABLE purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  supplier_site_id UUID REFERENCES supplier_sites(id),
  warehouse_id UUID REFERENCES warehouses(id),
  po_number VARCHAR(40) NOT NULL,
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_date DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ORDERED','PART_RECEIVED','RECEIVED','CANCELLED')),
  buyer_name VARCHAR(120),
  vendor_reference VARCHAR(80),
  currency_code CHAR(3) NOT NULL DEFAULT 'INR',
  payment_terms VARCHAR(80),
  delivery_terms VARCHAR(80),
  shipping_method VARCHAR(80),
  ship_to_name VARCHAR(160),
  ship_to_contact VARCHAR(120),
  ship_to_phone VARCHAR(30),
  ship_to_address TEXT,
  ship_to_city VARCHAR(80),
  ship_to_state VARCHAR(80),
  ship_to_postal_code VARCHAR(12),
  ship_to_country VARCHAR(80),
  bill_to_name VARCHAR(160),
  bill_to_gstin VARCHAR(15),
  bill_to_email VARCHAR(160),
  bill_to_address TEXT,
  bill_to_city VARCHAR(80),
  bill_to_state VARCHAR(80),
  bill_to_postal_code VARCHAR(12),
  bill_to_country VARCHAR(80),
  notes TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id, po_number)
);

CREATE TABLE purchase_order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES items(id),
  quantity NUMERIC(18,3) NOT NULL CHECK (quantity > 0),
  rate NUMERIC(18,4) NOT NULL CHECK (rate >= 0),
  tax_percent NUMERIC(6,3) NOT NULL DEFAULT 0,
  discount_percent NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100),
  expected_date DATE,
  line_total NUMERIC(18,2) NOT NULL
);

CREATE TABLE sales_orders (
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

CREATE TABLE sales_order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_order_id UUID NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES items(id),
  quantity NUMERIC(18,3) NOT NULL CHECK (quantity > 0),
  rate NUMERIC(18,4) NOT NULL CHECK (rate >= 0),
  tax_percent NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (tax_percent BETWEEN 0 AND 100),
  line_total NUMERIC(18,2) NOT NULL
);

CREATE TABLE goods_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  purchase_order_id UUID REFERENCES purchase_orders(id),
  receipt_number VARCHAR(40) NOT NULL,
  receipt_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('DRAFT','POSTED','REVERSED')),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id, receipt_number)
);

CREATE TABLE goods_receipt_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  goods_receipt_id UUID NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES items(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  received_quantity NUMERIC(18,3) NOT NULL CHECK (received_quantity > 0)
);

CREATE TABLE bom_headers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  product_item_id UUID NOT NULL REFERENCES items(id),
  version_no INTEGER NOT NULL DEFAULT 1,
  output_quantity NUMERIC(18,3) NOT NULL DEFAULT 1 CHECK (output_quantity > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id, product_item_id, version_no)
);

CREATE TABLE bom_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bom_id UUID NOT NULL REFERENCES bom_headers(id) ON DELETE CASCADE,
  material_item_id UUID NOT NULL REFERENCES items(id),
  quantity NUMERIC(18,3) NOT NULL CHECK (quantity > 0),
  scrap_percent NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (scrap_percent >= 0)
);

CREATE TABLE production_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  order_number VARCHAR(40) NOT NULL,
  bom_id UUID NOT NULL REFERENCES bom_headers(id),
  product_item_id UUID NOT NULL REFERENCES items(id),
  planned_quantity NUMERIC(18,3) NOT NULL CHECK (planned_quantity > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','RELEASED','IN_PROGRESS','COMPLETED','CANCELLED')),
  planned_start DATE,
  planned_end DATE,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id, order_number)
);

CREATE TABLE production_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  production_order_id UUID NOT NULL REFERENCES production_orders(id) ON DELETE CASCADE,
  material_item_id UUID NOT NULL REFERENCES items(id),
  planned_quantity NUMERIC(18,3) NOT NULL CHECK (planned_quantity >= 0),
  issued_quantity NUMERIC(18,3) NOT NULL DEFAULT 0 CHECK (issued_quantity >= 0),
  consumed_quantity NUMERIC(18,3) NOT NULL DEFAULT 0 CHECK (consumed_quantity >= 0)
);

CREATE TABLE production_outputs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  production_order_id UUID NOT NULL REFERENCES production_orders(id) ON DELETE CASCADE,
  good_quantity NUMERIC(18,3) NOT NULL DEFAULT 0 CHECK (good_quantity >= 0),
  rejected_quantity NUMERIC(18,3) NOT NULL DEFAULT 0 CHECK (rejected_quantity >= 0),
  wastage_quantity NUMERIC(18,3) NOT NULL DEFAULT 0 CHECK (wastage_quantity >= 0),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  item_id UUID NOT NULL REFERENCES items(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  transaction_type VARCHAR(30) NOT NULL CHECK (transaction_type IN ('PURCHASE_RECEIPT','PRODUCTION_ISSUE','PRODUCTION_OUTPUT','SALES_DISPATCH','STOCK_ADJUSTMENT','SALES_RETURN','PURCHASE_RETURN')),
  quantity_delta NUMERIC(18,3) NOT NULL CHECK (quantity_delta <> 0),
  unit_cost NUMERIC(18,4) NOT NULL DEFAULT 0,
  reference_type VARCHAR(30),
  reference_id UUID,
  transaction_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE stock_balances (
  company_id UUID NOT NULL REFERENCES companies(id),
  item_id UUID NOT NULL REFERENCES items(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  quantity NUMERIC(18,3) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(company_id, item_id, warehouse_id)
);

CREATE TABLE expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  category VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_items_company_name ON items(company_id, name);
CREATE INDEX idx_inventory_company_item_date ON inventory_transactions(company_id, item_id, transaction_date);
CREATE INDEX idx_purchase_company_date ON purchase_orders(company_id, order_date);
CREATE INDEX idx_sales_company_date ON sales_orders(company_id, order_date);
CREATE INDEX idx_production_company_status ON production_orders(company_id, status);
CREATE INDEX idx_expenses_company_date ON expenses(company_id, expense_date);
