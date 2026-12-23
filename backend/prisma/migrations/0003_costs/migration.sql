BEGIN;
SET LOCAL lock_timeout='5s';
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "project_cost_transactions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "task_id" UUID,
    "number" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "source_line" UUID NOT NULL,
    "purchase_line_id" UUID,
    "item_id" UUID,
    "warehouse_id" UUID,
    "parent_id" UUID,
    "quantity" DECIMAL(18,3) NOT NULL,
    "unit_cost" DECIMAL(22,6) NOT NULL,
    "actual" DECIMAL(20,2) NOT NULL,
    "commitment" DECIMAL(20,2) NOT NULL,
    "reserved" DECIMAL(18,3) NOT NULL,
    "currency" TEXT NOT NULL,
    "actor" UUID NOT NULL,
    "approver" UUID,
    "request_key" UUID NOT NULL,
    "details" JSONB NOT NULL,
    "posted_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_cost_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_cost_requests" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "task_id" UUID,
    "kind" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "description" TEXT NOT NULL,
    "actor" UUID NOT NULL,
    "reviewer" UUID,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "comment" TEXT,
    "request_key" UUID NOT NULL,
    "budget_version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ,

    CONSTRAINT "project_cost_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "project_cost_transactions_company_id_project_id_posted_at_idx" ON "project_cost_transactions"("company_id", "project_id", "posted_at");

-- CreateIndex
CREATE INDEX "project_cost_transactions_company_id_item_id_warehouse_id_idx" ON "project_cost_transactions"("company_id", "item_id", "warehouse_id");

-- CreateIndex
CREATE INDEX "project_cost_transactions_purchase_line_id_idx" ON "project_cost_transactions"("purchase_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_cost_transactions_company_id_number_key" ON "project_cost_transactions"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "project_cost_transactions_company_id_project_id_id_key" ON "project_cost_transactions"("company_id", "project_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "project_cost_transactions_company_id_request_key_key" ON "project_cost_transactions"("company_id", "request_key");

-- CreateIndex
CREATE UNIQUE INDEX "project_cost_transactions_company_id_kind_source_line_key" ON "project_cost_transactions"("company_id", "kind", "source_line");

-- CreateIndex
CREATE INDEX "project_cost_requests_company_id_project_id_status_idx" ON "project_cost_requests"("company_id", "project_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "project_cost_requests_company_id_request_key_key" ON "project_cost_requests"("company_id", "request_key");
CREATE TABLE project_purchase_splits (
 line_id uuid PRIMARY KEY REFERENCES purchase_order_lines(id) ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES companies(id), allocations jsonb NOT NULL
);
ALTER TABLE goods_receipt_lines ADD COLUMN purchase_order_line_id uuid REFERENCES purchase_order_lines(id);
ALTER TABLE inventory_transactions DROP CONSTRAINT inventory_transactions_transaction_type_check,
 ADD CONSTRAINT inventory_transactions_transaction_type_check CHECK(transaction_type IN ('PURCHASE_RECEIPT','PRODUCTION_ISSUE','PRODUCTION_OUTPUT','SALES_DISPATCH','STOCK_ADJUSTMENT','SALES_RETURN','PURCHASE_RETURN','PROJECT_ISSUE','PROJECT_RETURN'));
CREATE UNIQUE INDEX IF NOT EXISTS cost_item_company ON items(company_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS cost_warehouse_company ON warehouses(company_id,id);
ALTER TABLE project_cost_transactions
 ADD FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id),
 ADD FOREIGN KEY(company_id,project_id,task_id) REFERENCES project_tasks(company_id,project_id,id),
 ADD FOREIGN KEY(actor,company_id) REFERENCES users(id,company_id),
 ADD FOREIGN KEY(approver,company_id) REFERENCES users(id,company_id),
 ADD FOREIGN KEY(company_id,item_id) REFERENCES items(company_id,id),
 ADD FOREIGN KEY(company_id,warehouse_id) REFERENCES warehouses(company_id,id),
 ADD FOREIGN KEY(purchase_line_id) REFERENCES purchase_order_lines(id),
 ADD FOREIGN KEY(company_id,project_id,parent_id) REFERENCES project_cost_transactions(company_id,project_id,id),
 ADD CHECK(quantity>0 AND currency<>'');
ALTER TABLE project_cost_requests
 ADD FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id),
 ADD FOREIGN KEY(company_id,project_id,task_id) REFERENCES project_tasks(company_id,project_id,id),
 ADD FOREIGN KEY(actor,company_id) REFERENCES users(id,company_id),
 ADD FOREIGN KEY(reviewer,company_id) REFERENCES users(id,company_id),
 ADD CHECK(status IN ('Pending','Approved','Rejected') AND actor IS DISTINCT FROM reviewer AND amount>0);
CREATE TRIGGER immutable_costs BEFORE UPDATE OR DELETE ON project_cost_transactions FOR EACH ROW EXECUTE FUNCTION immutable_project_history();
CREATE FUNCTION protect_cost_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.status<>'Pending' OR NEW.status='Pending' OR NEW.reviewer IS NULL OR
 (to_jsonb(OLD)-ARRAY['status','comment','reviewer','decided_at']) IS DISTINCT FROM (to_jsonb(NEW)-ARRAY['status','comment','reviewer','decided_at'])
 THEN RAISE EXCEPTION 'Invalid cost decision'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_cost_decisions BEFORE UPDATE OR DELETE ON project_cost_requests FOR EACH ROW EXECUTE FUNCTION protect_cost_decision();
INSERT INTO document_types(code,title) VALUES ('PCT','Project cost'),('GRN','Goods receipt') ON CONFLICT DO NOTHING;
INSERT INTO permissions(company_id,module,action)
 SELECT id,'ProjectCosts',a FROM companies CROSS JOIN unnest(ARRAY['view','create','approve','export']) a ON CONFLICT DO NOTHING;
INSERT INTO permissions(company_id,module,action) SELECT id,'ProjectReversals','create' FROM companies ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(company_id,role_id,permission_id)
 SELECT r.company_id,r.id,p.id FROM roles r JOIN permissions p USING(company_id)
 WHERE p.module IN ('ProjectCosts','ProjectReversals') AND ((r.is_system AND r.name IN ('Company Admin','Super Admin')) OR
 (r.description='Project Management' AND (r.name IN ('Project Administrator','Project Finance Manager') OR
 (r.name='Project Manager' AND p.module='ProjectCosts' AND p.action IN ('view','create','export')))))
 ON CONFLICT DO NOTHING;
COMMIT;
