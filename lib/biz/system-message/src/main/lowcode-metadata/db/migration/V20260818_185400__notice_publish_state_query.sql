-- 发布状态由发布时间是否为空推导，保留前端使用的 publishStatus 参数。
INSERT INTO lowcode_query_condition (
    id, create_time, query_id, order_no, field_code, query_operator, value_type, param_name
)
SELECT
    -20260818185400,
    TIMESTAMP '2026-08-18 18:54:00',
    query.id,
    1,
    'publishedTime',
    'NULL_STATE',
    'SINGLE',
    'publishStatus'
FROM lowcode_query query
INNER JOIN lowcode_model model ON model.id = query.model_id
WHERE model.model_code = 'notice'
  AND query.query_code = 'publishStatus'
ON CONFLICT (query_id, order_no) DO UPDATE SET
    field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator,
    value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name;
