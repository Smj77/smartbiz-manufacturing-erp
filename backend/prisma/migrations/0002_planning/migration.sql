BEGIN;
SET LOCAL lock_timeout='5s';
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "project_tasks" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "parent_id" UUID,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "assignee" UUID,
    "start" DATE NOT NULL,
    "end" DATE NOT NULL,
    "status" TEXT NOT NULL,
    "weight" DECIMAL(12,3) NOT NULL,
    "progress" DECIMAL(5,2) NOT NULL,
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_task_dependencies" (
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "successor" UUID NOT NULL,
    "predecessor" UUID NOT NULL,

    CONSTRAINT "project_task_dependencies_pkey" PRIMARY KEY ("company_id","project_id","successor","predecessor")
);

-- CreateTable
CREATE TABLE "project_milestones" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "task_id" UUID,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "owner" UUID NOT NULL,
    "target" DATE NOT NULL,
    "status" TEXT NOT NULL,
    "details" JSONB NOT NULL,

    CONSTRAINT "project_milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_plan_versions" (
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "actor" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_plan_versions_pkey" PRIMARY KEY ("company_id","project_id","version")
);

-- CreateTable
CREATE TABLE "project_plan_files" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "task_id" UUID,
    "milestone_id" UUID,
    "name" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "actor" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_plan_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "project_tasks_company_id_project_id_id_key" ON "project_tasks"("company_id", "project_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "project_tasks_company_id_project_id_code_key" ON "project_tasks"("company_id", "project_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "project_milestones_company_id_project_id_id_key" ON "project_milestones"("company_id", "project_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "project_milestones_company_id_project_id_code_key" ON "project_milestones"("company_id", "project_id", "code");

-- CreateIndex
CREATE INDEX "project_plan_versions_company_id_project_id_kind_number_idx" ON "project_plan_versions"("company_id", "project_id", "kind", "number");

-- CreateIndex
CREATE INDEX "project_plan_files_company_id_project_id_idx" ON "project_plan_files"("company_id", "project_id");
ALTER TABLE project_tasks ADD FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id);
ALTER TABLE project_task_dependencies ADD FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id);
ALTER TABLE project_milestones ADD FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id);
ALTER TABLE project_plan_versions ADD FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id);
ALTER TABLE project_plan_files ADD FOREIGN KEY(company_id,project_id) REFERENCES projects(company_id,id);
ALTER TABLE project_tasks ADD FOREIGN KEY(company_id,project_id,parent_id) REFERENCES project_tasks(company_id,project_id,id),
 ADD FOREIGN KEY(assignee,company_id) REFERENCES users(id,company_id),
 ADD CHECK("end">=start AND weight>0 AND progress BETWEEN 0 AND 100);
ALTER TABLE project_task_dependencies ADD FOREIGN KEY(company_id,project_id,successor) REFERENCES project_tasks(company_id,project_id,id),
 ADD FOREIGN KEY(company_id,project_id,predecessor) REFERENCES project_tasks(company_id,project_id,id), ADD CHECK(successor<>predecessor);
ALTER TABLE project_milestones ADD FOREIGN KEY(company_id,project_id,task_id) REFERENCES project_tasks(company_id,project_id,id), ADD FOREIGN KEY(owner,company_id) REFERENCES users(id,company_id);
ALTER TABLE project_plan_versions ADD FOREIGN KEY(actor,company_id) REFERENCES users(id,company_id);
ALTER TABLE project_plan_files ADD FOREIGN KEY(actor,company_id) REFERENCES users(id,company_id),
 ADD FOREIGN KEY(company_id,project_id,task_id) REFERENCES project_tasks(company_id,project_id,id),
 ADD FOREIGN KEY(company_id,project_id,milestone_id) REFERENCES project_milestones(company_id,project_id,id),
 ADD CHECK(num_nonnulls(task_id,milestone_id)=1);
CREATE TRIGGER preserve_plan_versions BEFORE UPDATE OR DELETE ON project_plan_versions FOR EACH ROW EXECUTE FUNCTION immutable_project_history();
CREATE TRIGGER preserve_plan_files BEFORE UPDATE OR DELETE ON project_plan_files FOR EACH ROW EXECUTE FUNCTION immutable_project_history();
INSERT INTO permissions(company_id,module,action)
 SELECT id,m,a FROM companies CROSS JOIN (VALUES ('ProjectBudgets','edit'),('ProjectBudgets','approve'),('ProjectPlanning','edit'),('ProjectPlanning','approve'),('ProjectTasks','edit'),('ProjectMilestones','approve')) v(m,a) ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(company_id,role_id,permission_id)
 SELECT r.company_id,r.id,p.id FROM roles r JOIN permissions p USING(company_id)
 WHERE p.module IN ('ProjectBudgets','ProjectPlanning','ProjectTasks','ProjectMilestones') AND (
 (r.is_system AND r.name IN ('Company Admin','Super Admin')) OR
 (r.description='Project Management' AND (
 r.name='Project Administrator' OR
 r.name='Project Manager' AND (p.action='edit' OR p.module IN ('ProjectPlanning','ProjectMilestones')) OR
 r.name='Project Finance Manager' AND p.module='ProjectBudgets' OR
 r.name='Project Planner' AND p.module IN ('ProjectPlanning','ProjectTasks') AND p.action='edit' OR
 r.name='Project Approver' AND p.action='approve' OR
 r.name='Project Team Member' AND p.module='ProjectTasks')))
 ON CONFLICT DO NOTHING;
COMMIT;
