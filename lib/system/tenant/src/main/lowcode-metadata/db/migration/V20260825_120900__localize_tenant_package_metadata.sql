UPDATE lowcode_model
SET name = '租户套餐',
    update_time = TIMESTAMP '2026-08-25 12:09:00',
    version = version + 1
WHERE model_code = 'tenantPackage'
  AND name IS DISTINCT FROM '租户套餐';

WITH field_text(field_code, label) AS (
    VALUES
      ('menuIds', '菜单编号集合'),
      ('name', '套餐名称'),
      ('remark', '套餐备注'),
      ('status', '套餐状态')
)
UPDATE lowcode_field field
SET label = field_text.label,
    update_time = TIMESTAMP '2026-08-25 12:09:00'
FROM lowcode_model model, field_text
WHERE field.model_id = model.id
  AND model.model_code = 'tenantPackage'
  AND field.field_code = field_text.field_code
  AND field.label IS DISTINCT FROM field_text.label;

WITH query_text(query_code, label) AS (
    VALUES
      ('name', '套餐名称'),
      ('remark', '套餐备注'),
      ('status', '套餐状态')
)
UPDATE lowcode_query query
SET label = query_text.label,
    update_time = TIMESTAMP '2026-08-25 12:09:00'
FROM lowcode_model model, query_text
WHERE query.model_id = model.id
  AND model.model_code = 'tenantPackage'
  AND query.query_code = query_text.query_code
  AND query.label IS DISTINCT FROM query_text.label;
