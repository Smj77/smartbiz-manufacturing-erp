-- Settings & Administration foundation. Additive only; existing ERP records are retained.
BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS username VARCHAR(60);
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;

ALTER TABLE roles ADD COLUMN IF NOT EXISTS description VARCHAR(240);
ALTER TABLE roles ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE roles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE roles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE users ADD CONSTRAINT users_id_company_unique UNIQUE (id, company_id);
ALTER TABLE roles ADD CONSTRAINT roles_id_company_unique UNIQUE (id, company_id);
ALTER TABLE user_roles ADD COLUMN IF NOT EXISTS company_id UUID;
ALTER TABLE user_roles ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ NOT NULL DEFAULT now();
UPDATE user_roles ur SET company_id = r.company_id FROM roles r WHERE r.id = ur.role_id AND ur.company_id IS NULL;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM user_roles ur
    JOIN users u ON u.id = ur.user_id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.company_id <> r.company_id OR ur.company_id <> r.company_id
  ) THEN
    RAISE EXCEPTION 'Existing user-role assignments cross company boundaries; resolve them before applying this migration.';
  END IF;
END $$;
ALTER TABLE user_roles ALTER COLUMN company_id SET NOT NULL;
ALTER TABLE user_roles ADD CONSTRAINT user_roles_company_fk FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
ALTER TABLE user_roles ADD CONSTRAINT user_roles_user_company_fk FOREIGN KEY (user_id, company_id) REFERENCES users(id, company_id) ON DELETE CASCADE;
ALTER TABLE user_roles ADD CONSTRAINT user_roles_role_company_fk FOREIGN KEY (role_id, company_id) REFERENCES roles(id, company_id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS company_settings (
  company_id UUID PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  pan VARCHAR(10),
  financial_year_start_month SMALLINT NOT NULL DEFAULT 4 CHECK (financial_year_start_month BETWEEN 1 AND 12),
  date_format VARCHAR(20) NOT NULL DEFAULT 'DD-MM-YYYY',
  time_format VARCHAR(8) NOT NULL DEFAULT '12h' CHECK (time_format IN ('12h', '24h')),
  timezone VARCHAR(80) NOT NULL DEFAULT 'Asia/Kolkata',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  module VARCHAR(40) NOT NULL,
  action VARCHAR(20) NOT NULL,
  CONSTRAINT permissions_action_check CHECK (action IN ('view','create','edit','delete','approve','export')),
  CONSTRAINT permissions_company_module_action_unique UNIQUE (company_id, module, action),
  CONSTRAINT permissions_id_company_unique UNIQUE (id, company_id)
);

CREATE TABLE IF NOT EXISTS role_permissions (
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  role_id UUID NOT NULL,
  permission_id UUID NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT role_permissions_role_company_fk FOREIGN KEY (role_id, company_id) REFERENCES roles(id, company_id) ON DELETE CASCADE,
  CONSTRAINT role_permissions_permission_company_fk FOREIGN KEY (permission_id, company_id) REFERENCES permissions(id, company_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_role_permissions_company_role ON role_permissions(company_id, role_id);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT auth_sessions_user_company_fk FOREIGN KEY (user_id, company_id) REFERENCES users(id, company_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_company_user_expiry ON auth_sessions(company_id, user_id, expires_at);

CREATE TABLE IF NOT EXISTS login_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
  user_id UUID,
  identifier_hash CHAR(64) NOT NULL,
  succeeded BOOLEAN NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT login_history_user_company_fk FOREIGN KEY (user_id, company_id) REFERENCES users(id, company_id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_login_history_company_date ON login_history(company_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS application_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  category VARCHAR(40) NOT NULL,
  key VARCHAR(80) NOT NULL,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(company_id, category, key)
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  key VARCHAR(40) NOT NULL,
  in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id, key),
  CONSTRAINT notification_preferences_user_company_fk FOREIGN KEY(user_id, company_id) REFERENCES users(id, company_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_notification_preferences_company_user ON notification_preferences(company_id, user_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  actor_user_id UUID,
  action VARCHAR(60) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(80),
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT audit_logs_actor_user_fk FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_company_created ON audit_logs(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_company_entity ON audit_logs(company_id, entity_type, entity_id);

CREATE TABLE IF NOT EXISTS backup_settings (
  company_id UUID PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  frequency VARCHAR(20) NOT NULL DEFAULT 'daily' CHECK (frequency IN ('daily','weekly','monthly')),
  retention_days INTEGER NOT NULL DEFAULT 30 CHECK (retention_days BETWEEN 1 AND 3650),
  provider VARCHAR(30) NOT NULL DEFAULT 'local' CHECK (provider IN ('local','google_drive')),
  google_drive_configured BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS backup_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL CHECK (status IN ('queued','running','succeeded','failed','not_implemented')),
  provider VARCHAR(30) NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  message VARCHAR(240)
);
CREATE INDEX IF NOT EXISTS idx_backup_runs_company_started ON backup_runs(company_id, started_at DESC);

INSERT INTO company_settings(company_id)
SELECT id FROM companies ON CONFLICT(company_id) DO NOTHING;
INSERT INTO backup_settings(company_id)
SELECT id FROM companies ON CONFLICT(company_id) DO NOTHING;

INSERT INTO permissions(company_id, module, action)
SELECT c.id, m.module, a.action
FROM companies c
CROSS JOIN (VALUES ('Dashboard'),('Masters'),('Purchase'),('Inventory'),('Production'),('Sales'),('Expenses'),('Reports'),('Settings'),('BackupRecovery')) AS m(module)
CROSS JOIN (VALUES ('view'),('create'),('edit'),('delete'),('approve'),('export')) AS a(action)
ON CONFLICT(company_id, module, action) DO NOTHING;

INSERT INTO roles(company_id, name, description, is_system)
SELECT c.id, r.name, r.description, TRUE
FROM companies c
CROSS JOIN (VALUES
  ('Super Admin','Full company administration access'),
  ('Company Admin','Company administration access'),
  ('Manager','Cross-functional management access'),
  ('Supervisor','Production and operational access'),
  ('Operator','Shop-floor operation access'),
  ('Accountant','Financial and procurement access'),
  ('Viewer','Read-only access')
) AS r(name, description)
ON CONFLICT(company_id, name) DO NOTHING;

INSERT INTO role_permissions(company_id, role_id, permission_id)
SELECT r.company_id, r.id, p.id
FROM roles r JOIN permissions p ON p.company_id = r.company_id
WHERE r.name IN ('Super Admin','Company Admin') AND r.is_system
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(company_id, role_id, permission_id)
SELECT r.company_id, r.id, p.id
FROM roles r JOIN permissions p ON p.company_id = r.company_id
WHERE r.name = 'Manager' AND p.action IN ('view','create','edit','approve','export')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(company_id, role_id, permission_id)
SELECT r.company_id, r.id, p.id
FROM roles r JOIN permissions p ON p.company_id = r.company_id
WHERE r.name = 'Supervisor' AND p.module IN ('Dashboard','Masters','Purchase','Inventory','Production','Sales') AND p.action IN ('view','create','edit','approve')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(company_id, role_id, permission_id)
SELECT r.company_id, r.id, p.id
FROM roles r JOIN permissions p ON p.company_id = r.company_id
WHERE r.name = 'Operator' AND p.module IN ('Dashboard','Masters','Inventory','Production') AND p.action IN ('view','create','edit')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(company_id, role_id, permission_id)
SELECT r.company_id, r.id, p.id
FROM roles r JOIN permissions p ON p.company_id = r.company_id
WHERE r.name = 'Accountant' AND p.module IN ('Dashboard','Masters','Purchase','Sales','Expenses','Reports') AND p.action IN ('view','create','edit','approve','export')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(company_id, role_id, permission_id)
SELECT r.company_id, r.id, p.id FROM roles r JOIN permissions p ON p.company_id = r.company_id
WHERE r.name = 'Viewer' AND p.action = 'view' ON CONFLICT DO NOTHING;

INSERT INTO application_settings(company_id, category, key, value)
SELECT id, defaults.category, defaults.key, defaults.value::jsonb
FROM companies
CROSS JOIN (VALUES
  ('inventory','allowNegativeStock','false'),
  ('inventory','valuationMethod','"weighted_average"'),
  ('purchase','approvalRequired','false'),
  ('purchase','documentPrefix','"PO-"'),
  ('purchase','nextNumber','1'),
  ('purchase','defaultPaymentTerms','"Net 30"'),
  ('sales','approvalRequired','false'),
  ('sales','orderPrefix','"SO-"'),
  ('sales','invoicePrefix','"INV-"'),
  ('sales','nextNumber','1'),
  ('production','approvalRequired','false'),
  ('production','orderPrefix','"PRD-"'),
  ('production','nextNumber','1'),
  ('general','mandatoryFields','[]')
) AS defaults(category, key, value)
ON CONFLICT(company_id, category, key) DO NOTHING;

COMMIT;
