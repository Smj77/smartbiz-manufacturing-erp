-- Operational directory only. Login accounts remain optional and independent.
CREATE TABLE employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  code varchar(32) NOT NULL,
  name varchar(120) NOT NULL,
  department varchar(80) NOT NULL,
  user_id uuid,
  active boolean NOT NULL DEFAULT true,
  UNIQUE(company_id,id),
  UNIQUE(company_id,code),
  UNIQUE(company_id,user_id),
  FOREIGN KEY(user_id,company_id) REFERENCES users(id,company_id) ON DELETE RESTRICT
);
CREATE TABLE resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  code varchar(32) NOT NULL,
  name varchar(120) NOT NULL,
  kind varchar(16) NOT NULL CHECK(kind IN ('Employee','Equipment','Work area','Other')),
  employee_id uuid,
  active boolean NOT NULL DEFAULT true,
  UNIQUE(company_id,code),
  UNIQUE(company_id,employee_id),
  FOREIGN KEY(company_id,employee_id) REFERENCES employees(company_id,id) ON DELETE RESTRICT,
  CHECK((kind='Employee')=(employee_id IS NOT NULL))
);
