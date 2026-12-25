BEGIN;
DROP INDEX one_sales_dispatch;
CREATE INDEX sales_dispatch_history ON operating_events(company_id,(details->>'order'))
 WHERE area='sales' AND action='Dispatch';

-- Legacy dispatches covered every line. Returned shipments close the original demand.
CREATE VIEW sales_dispatch_remaining AS
WITH sent AS (
 SELECT e.company_id,e.details->>'order' AS order_id,l->>'lineId' AS line_id,
 sum((l->>'quantity')::numeric) AS shipped
 FROM operating_events e CROSS JOIN LATERAL jsonb_array_elements((e.details->>'snapshot')::jsonb) l
 WHERE e.area='sales' AND e.action='Dispatch'
 GROUP BY 1,2,3
)
SELECT o.company_id,o.id AS order_id,l.id AS line_id,l.quantity,
 CASE WHEN legacy.order_id IS NOT NULL THEN 0 ELSE l.quantity-coalesce(s.shipped,0) END AS remaining
 FROM sales_orders o JOIN sales_order_lines l ON l.sales_order_id=o.id
 LEFT JOIN sent s ON s.company_id=o.company_id AND s.order_id=o.id::text AND s.line_id=l.id::text
 LEFT JOIN sent legacy ON legacy.company_id=o.company_id AND legacy.order_id=o.id::text AND legacy.line_id IS NULL
 WHERE o.status='ORDERED';
COMMIT;
