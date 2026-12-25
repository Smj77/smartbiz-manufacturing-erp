BEGIN;
ALTER TABLE inventory_transactions
  ADD COLUMN lot_code varchar(64) NOT NULL DEFAULT '',
  ADD COLUMN serial_code varchar(80) NOT NULL DEFAULT '',
  ADD COLUMN expiry date,
  ADD CHECK (serial_code='' OR abs(quantity_delta)=1),
  ADD CHECK (expiry IS NULL OR lot_code<>''),
  DROP CONSTRAINT inventory_transactions_transaction_type_check,
  ADD CONSTRAINT inventory_transactions_transaction_type_check CHECK(transaction_type IN
  ('PURCHASE_RECEIPT','PRODUCTION_ISSUE','PRODUCTION_OUTPUT','SALES_DISPATCH','STOCK_ADJUSTMENT',
   'SALES_RETURN','PURCHASE_RETURN','PROJECT_ISSUE','PROJECT_RETURN','MATERIAL_RECEIPT','MATERIAL_ISSUE','TRANSFER_OUT','TRANSFER_IN'));
CREATE INDEX inventory_position ON inventory_transactions(company_id,item_id,warehouse_id,lot_code,serial_code);
CREATE UNIQUE INDEX inventory_serial_origin ON inventory_transactions(company_id,item_id,serial_code)
  WHERE serial_code<>'' AND quantity_delta>0 AND transaction_type<>'TRANSFER_IN';
CREATE TABLE inventory_operations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies(id),
 request_key uuid NOT NULL, payload text NOT NULL, action varchar(20) NOT NULL
 CHECK(action IN ('receipt','issue','transfer','reserve','release','count','adjust','approve','reject','cost')),
 item_id uuid NOT NULL, warehouse_id uuid, destination uuid, lot_code varchar(64) NOT NULL DEFAULT '',
 serial_code varchar(80) NOT NULL DEFAULT '', expiry date, quantity numeric(18,3) NOT NULL,
 previous numeric(18,3), held numeric(18,3) NOT NULL DEFAULT 0, unit_cost numeric(18,4) NOT NULL,
 previous_cost numeric(18,4), reason varchar(300) NOT NULL, actor uuid NOT NULL,
 parent_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(company_id,id), UNIQUE(company_id,request_key),
 FOREIGN KEY(company_id,item_id) REFERENCES items(company_id,id),
 FOREIGN KEY(company_id,warehouse_id) REFERENCES warehouses(company_id,id),
 FOREIGN KEY(company_id,destination) REFERENCES warehouses(company_id,id),
 FOREIGN KEY(actor,company_id) REFERENCES users(id,company_id),
 FOREIGN KEY(company_id,parent_id) REFERENCES inventory_operations(company_id,id),
 CHECK((action='cost')=(warehouse_id IS NULL)),
 CHECK((action='transfer')=(destination IS NOT NULL)), CHECK(warehouse_id<>destination),
 CHECK(held=0 OR action IN ('reserve','release','issue'))
);
CREATE UNIQUE INDEX inventory_one_review ON inventory_operations(company_id,parent_id) WHERE action IN ('approve','reject');
CREATE INDEX inventory_op_history ON inventory_operations(company_id,created_at);
CREATE INDEX inventory_op_parent ON inventory_operations(company_id,parent_id);
CREATE INDEX inventory_holds ON inventory_operations(company_id,item_id,warehouse_id,lot_code,serial_code) WHERE held<>0;

-- Quantities come only from the ledger. Project reservations belong to untracked stock.
CREATE VIEW inventory_positions AS
WITH entries AS (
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
