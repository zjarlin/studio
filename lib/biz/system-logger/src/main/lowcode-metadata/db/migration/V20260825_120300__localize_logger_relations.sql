WITH relation_text(model_code, relation_code, label) AS (
    VALUES
      ('apiAccessLog', 'user', '请求用户'),
      ('apiErrorLog', 'processUser', '处理用户'),
      ('apiErrorLog', 'user', '异常请求用户'),
      ('loginLog', 'user', '登录用户')
)
UPDATE lowcode_relation relation
SET label = relation_text.label,
    update_time = TIMESTAMP '2026-08-25 12:03:00'
FROM lowcode_model model, relation_text
WHERE relation.model_id = model.id
  AND model.model_code = relation_text.model_code
  AND relation.relation_code = relation_text.relation_code
  AND relation.label IS DISTINCT FROM relation_text.label;
