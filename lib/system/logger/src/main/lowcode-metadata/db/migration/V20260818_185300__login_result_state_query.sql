-- 登录结果沿用前端布尔状态参数：true 匹配 0，false 匹配大于 0。
INSERT INTO lowcode_query_condition (
    id, create_time, query_id, order_no, field_code, query_operator, value_type, param_name
)
SELECT
    -20260818185300,
    TIMESTAMP '2026-08-18 18:53:00',
    query.id,
    1,
    'result',
    'ZERO_STATE',
    'SINGLE',
    'status'
FROM lowcode_query query
INNER JOIN lowcode_model model ON model.id = query.model_id
WHERE model.model_code = 'loginLog'
  AND query.query_code = 'status'
ON CONFLICT (query_id, order_no) DO UPDATE SET
    field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator,
    value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name;
