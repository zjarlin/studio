UPDATE lowcode_model
SET name = '项目',
    update_time = TIMESTAMP '2026-08-25 12:11:00',
    version = version + 1
WHERE model_code = 'iotProject'
  AND name IS DISTINCT FROM '项目';

WITH query_text(query_code, label) AS (
    VALUES
      ('description', '项目描述'),
      ('name', '项目名称'),
      ('status', '项目状态')
)
UPDATE lowcode_query query
SET label = query_text.label,
    update_time = TIMESTAMP '2026-08-25 12:11:00'
FROM lowcode_model model, query_text
WHERE query.model_id = model.id
  AND model.model_code = 'iotProject'
  AND query.query_code = query_text.query_code
  AND query.label IS DISTINCT FROM query_text.label;

UPDATE lowcode_relation relation
SET label = '项目成员',
    update_time = TIMESTAMP '2026-08-25 12:11:00'
FROM lowcode_model model
WHERE relation.model_id = model.id
  AND model.model_code = 'iotProject'
  AND relation.relation_code = 'users'
  AND relation.label IS DISTINCT FROM '项目成员';
