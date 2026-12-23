BEGIN;
SET LOCAL lock_timeout='5s';
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "project_settings" (
    "company_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "actor" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_settings_pkey" PRIMARY KEY ("company_id","version")
);

-- CreateTable
CREATE TABLE "project_proposals" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "owner" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Draft',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "amount" DECIMAL(20,2) NOT NULL,
    "manager" UUID,
    "sponsor" UUID,
    "customer" UUID,
    "data" JSONB NOT NULL,
    "current_role" UUID,
    "stage" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_proposal_revisions" (
    "company_id" UUID NOT NULL,
    "proposal_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_proposal_revisions_pkey" PRIMARY KEY ("company_id","proposal_id","revision")
);

-- CreateTable
CREATE TABLE "project_approval_history" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "proposal_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "actor" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "comment" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_approval_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proposal_files" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "proposal_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "actor" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "proposal_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "proposal_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Planned',
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "manager" UUID NOT NULL,
    "sponsor" UUID NOT NULL,
    "customer" UUID,
    "planned_start" DATE NOT NULL,
    "planned_end" DATE NOT NULL,
    "actual_start" DATE,
    "actual_end" DATE,
    "investment" DECIMAL(20,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_members" (
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,

    CONSTRAINT "project_members_pkey" PRIMARY KEY ("company_id","project_id","user_id")
);

-- CreateIndex
CREATE INDEX "project_proposals_company_id_status_current_role_idx" ON "project_proposals"("company_id", "status", "current_role");

-- CreateIndex
CREATE INDEX "project_proposals_company_id_owner_updated_at_idx" ON "project_proposals"("company_id", "owner", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_proposals_company_id_number_key" ON "project_proposals"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "project_proposals_company_id_id_key" ON "project_proposals"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "project_approval_history_company_id_proposal_id_version_key" ON "project_approval_history"("company_id", "proposal_id", "version");

-- CreateIndex
CREATE INDEX "proposal_files_company_id_proposal_id_idx" ON "proposal_files"("company_id", "proposal_id");

-- CreateIndex
CREATE INDEX "projects_company_id_status_manager_idx" ON "projects"("company_id", "status", "manager");

-- CreateIndex
CREATE UNIQUE INDEX "projects_company_id_id_key" ON "projects"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "projects_company_id_proposal_id_key" ON "projects"("company_id", "proposal_id");

-- CreateIndex
CREATE UNIQUE INDEX "projects_company_id_code_key" ON "projects"("company_id", "code");

-- CreateIndex
CREATE INDEX "project_members_company_id_user_id_idx" ON "project_members"("company_id", "user_id");

-- AddForeignKey
ALTER TABLE "project_proposal_revisions" ADD CONSTRAINT "project_proposal_revisions_company_id_proposal_id_fkey" FOREIGN KEY ("company_id", "proposal_id") REFERENCES "project_proposals"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_approval_history" ADD CONSTRAINT "project_approval_history_company_id_proposal_id_fkey" FOREIGN KEY ("company_id", "proposal_id") REFERENCES "project_proposals"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_files" ADD CONSTRAINT "proposal_files_company_id_proposal_id_fkey" FOREIGN KEY ("company_id", "proposal_id") REFERENCES "project_proposals"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_company_id_proposal_id_fkey" FOREIGN KEY ("company_id", "proposal_id") REFERENCES "project_proposals"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_members" ADD CONSTRAINT "project_members_company_id_project_id_fkey" FOREIGN KEY ("company_id", "project_id") REFERENCES "projects"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE permissions DROP CONSTRAINT permissions_action_check;
ALTER TABLE permissions ADD CONSTRAINT permissions_action_check CHECK (
 action IN ('view','create','edit','delete','approve','export') OR
 (module='Documents' AND action IN ('generate','download','print')) OR
 (module IN ('DocumentTemplates','DocumentSequences') AND action='manage') OR
 (module='Projects' AND action IN ('all','submit','reject','return','convert','finance','manage','upload','generate','withdraw','configure')));
INSERT INTO document_types VALUES ('PPR','Project proposal'),('PRJ','Project'),('PAPP','Investment approval report') ON CONFLICT DO NOTHING;
INSERT INTO permissions(company_id,module,action)
 SELECT id,'Projects',a FROM companies CROSS JOIN unnest(ARRAY['view','all','create','edit','submit','withdraw','approve','reject','return','convert','manage','finance','upload','generate','export','configure']) a ON CONFLICT DO NOTHING;
WITH templates(name,actions) AS (VALUES
 ('Project Administrator','view all create edit submit withdraw approve reject return convert manage finance upload generate export configure'),
 ('Project Manager','view create edit submit withdraw convert manage finance upload generate export'),
 ('Project Planner','view'),
 ('Project Finance Manager','view finance generate export approve reject return'),
 ('Project Approver','view finance approve reject return generate'),
 ('Project Team Member','view create edit submit withdraw upload finance'),
 ('Project Viewer','view')),
 added AS (INSERT INTO roles(company_id,name,description) SELECT c.id,t.name,'Project Management' FROM companies c CROSS JOIN templates t ON CONFLICT DO NOTHING RETURNING id,company_id,name)
 INSERT INTO role_permissions(company_id,role_id,permission_id)
 SELECT r.company_id,r.id,p.id FROM added r JOIN templates t USING(name) JOIN permissions p ON p.company_id=r.company_id AND p.module='Projects' AND p.action=ANY(string_to_array(t.actions,' '));
INSERT INTO role_permissions(company_id,role_id,permission_id)
 SELECT r.company_id,r.id,p.id FROM roles r JOIN permissions p USING(company_id) WHERE r.is_system AND r.name IN ('Super Admin','Company Admin') AND p.module='Projects' ON CONFLICT DO NOTHING;
CREATE UNIQUE INDEX IF NOT EXISTS project_customer_company ON customers(company_id,id);
ALTER TABLE project_proposals ADD FOREIGN KEY(company_id) REFERENCES companies(id),
 ADD FOREIGN KEY(owner,company_id) REFERENCES users(id,company_id),
 ADD FOREIGN KEY(manager,company_id) REFERENCES users(id,company_id),
 ADD FOREIGN KEY(sponsor,company_id) REFERENCES users(id,company_id),
 ADD FOREIGN KEY(company_id,customer) REFERENCES customers(company_id,id),
 ADD FOREIGN KEY("current_role",company_id) REFERENCES roles(id,company_id),
 ADD CHECK(amount>=0 AND status IN ('Draft','Submitted','Under Review','Returned','Rejected','Withdrawn','Approved'));
ALTER TABLE projects ADD FOREIGN KEY(manager,company_id) REFERENCES users(id,company_id),
 ADD FOREIGN KEY(sponsor,company_id) REFERENCES users(id,company_id),
 ADD FOREIGN KEY(company_id,customer) REFERENCES customers(company_id,id),
 ADD CHECK(planned_end>=planned_start AND status IN ('Planned','Active','On Hold','Completed','Closed','Cancelled'));
ALTER TABLE project_members ADD FOREIGN KEY(user_id,company_id) REFERENCES users(id,company_id);
ALTER TABLE project_settings ADD FOREIGN KEY(actor,company_id) REFERENCES users(id,company_id);
ALTER TABLE project_approval_history ADD FOREIGN KEY(actor,company_id) REFERENCES users(id,company_id);
ALTER TABLE proposal_files ADD FOREIGN KEY(actor,company_id) REFERENCES users(id,company_id);
CREATE FUNCTION immutable_project_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Project history is append-only'; END $$;
CREATE TRIGGER protect_project_settings BEFORE UPDATE OR DELETE ON project_settings FOR EACH ROW EXECUTE FUNCTION immutable_project_history();
CREATE TRIGGER protect_project_proposal_revisions BEFORE UPDATE OR DELETE ON project_proposal_revisions FOR EACH ROW EXECUTE FUNCTION immutable_project_history();
CREATE TRIGGER protect_project_approval_history BEFORE UPDATE OR DELETE ON project_approval_history FOR EACH ROW EXECUTE FUNCTION immutable_project_history();
CREATE TRIGGER protect_proposal_files BEFORE UPDATE OR DELETE ON proposal_files FOR EACH ROW EXECUTE FUNCTION immutable_project_history();
COMMIT;
