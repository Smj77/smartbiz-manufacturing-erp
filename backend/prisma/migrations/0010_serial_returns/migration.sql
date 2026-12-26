BEGIN;
CREATE UNIQUE INDEX inventory_serial_first_receipt ON inventory_transactions(company_id,item_id,serial_code)
  WHERE serial_code<>'' AND quantity_delta>0 AND transaction_type NOT IN ('TRANSFER_IN','SALES_RETURN');
DROP INDEX inventory_serial_origin;
COMMIT;
