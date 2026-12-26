BEGIN;
ALTER TABLE operating_events DROP CONSTRAINT operating_events_area_check,
  ADD CONSTRAINT operating_events_area_check CHECK(area IN
    ('production','sales','quality','maintenance','finance','payroll','workflow','branches'));
CREATE UNIQUE INDEX staff_day ON operating_events(company_id,(details->>'employee'),(details->>'date'))
  WHERE area='payroll' AND action IN ('Attendance','Leave');
CREATE UNIQUE INDEX payroll_month ON operating_events(company_id,(details->>'employee'),(details->>'month'))
  WHERE area='payroll' AND action='Payroll';
CREATE UNIQUE INDEX branch_location ON operating_events(company_id,(details->>'warehouse'))
  WHERE area='branches' AND action='Branch';
INSERT INTO permissions(company_id,module,action)
 SELECT c.id,m,a FROM companies c CROSS JOIN unnest(ARRAY['Payroll','Workflow','Branches']) m
 CROSS JOIN unnest(ARRAY['view','create','approve']) a ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(company_id,role_id,permission_id)
 SELECT r.company_id,r.id,p.id FROM roles r JOIN permissions p USING(company_id)
 WHERE r.is_system AND r.name IN ('Company Admin','Super Admin')
 AND p.module IN ('Payroll','Workflow','Branches') AND p.action IN ('view','create','approve') ON CONFLICT DO NOTHING;
COMMIT;
