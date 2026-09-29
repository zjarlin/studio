UPDATE lowcode_model
SET route_config = jsonb_set(
        route_config,
        '{defaultOrders}',
        '[{"propertyName":"sortOrder","direction":"ASC"},{"propertyName":"id","direction":"DESC"}]'::jsonb,
        TRUE
    ),
    update_time = TIMESTAMP '2026-08-24 12:10:00'
WHERE model_code = 'companyHistory'
  AND route_config IS NOT NULL;

UPDATE lowcode_route_binding
SET route_config = jsonb_set(
        route_config,
        '{defaultOrders}',
        '[{"propertyName":"sortOrder","direction":"ASC"},{"propertyName":"id","direction":"DESC"}]'::jsonb,
        TRUE
    ),
    update_time = TIMESTAMP '2026-08-24 12:10:00'
WHERE target_module = ':lib:biz:offcial'
  AND route_config ->> 'className' = 'CompanyHistory';
