UPDATE lowcode_model
SET name = '地区',
    update_time = TIMESTAMP '2026-08-25 12:01:00',
    version = version + 1
WHERE model_code = 'area'
  AND name IS DISTINCT FROM '地区';

WITH field_text(field_code, label) AS (
    VALUES
      ('name', '地区名称'),
      ('type', '地区类型')
)
UPDATE lowcode_field field
SET label = field_text.label,
    update_time = TIMESTAMP '2026-08-25 12:01:00'
FROM lowcode_model model, field_text
WHERE field.model_id = model.id
  AND model.model_code = 'area'
  AND field.field_code = field_text.field_code
  AND field.label IS DISTINCT FROM field_text.label;

WITH query_text(query_code, label) AS (
    VALUES
      ('leafFlag', '是否叶子节点'),
      ('name', '地区名称'),
      ('parentId', '上级地区编号'),
      ('type', '地区类型')
)
UPDATE lowcode_query query
SET label = query_text.label,
    update_time = TIMESTAMP '2026-08-25 12:01:00'
FROM lowcode_model model, query_text
WHERE query.model_id = model.id
  AND model.model_code = 'area'
  AND query.query_code = query_text.query_code
  AND query.label IS DISTINCT FROM query_text.label;
