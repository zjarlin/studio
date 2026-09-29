-- 数据库元数据保存 LIKE；OR 查询组由编译器统一转换为运行时 KEYWORD。
UPDATE lowcode_query_condition condition
SET query_operator = 'LIKE',
    update_time = TIMESTAMP '2026-08-19 02:00:10'
FROM lowcode_query query
JOIN lowcode_model model ON model.id = query.model_id
WHERE condition.query_id = query.id
  AND model.model_code = 'iotWorkOrder'
  AND query.query_code = 'keyword'
  AND condition.field_code IN ('orderNo', 'title');
