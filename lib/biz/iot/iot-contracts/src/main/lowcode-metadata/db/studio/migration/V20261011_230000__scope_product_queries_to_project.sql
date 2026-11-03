-- 产品列表与设备列表共用既有业务项目过滤，避免全局项目切换后混入其他项目资产。
WITH project_query AS (
    INSERT INTO lowcode_query (
        id, create_time, update_time, model_id, order_no, query_code, label, query_logic
    )
    SELECT -20261011230001, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, id,
           100, 'projectId', '所属项目编号', 'AND'
    FROM lowcode_model WHERE model_code = 'iotProduct'
    ON CONFLICT (model_id, query_code) DO UPDATE SET
        update_time = EXCLUDED.update_time,
        label = EXCLUDED.label
    RETURNING id
)
INSERT INTO lowcode_query_condition (
    id, create_time, update_time, query_id, order_no, field_code,
    query_operator, value_type, param_name
)
SELECT -20261011230002, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, id, 1, 'projectId',
       'EQ', 'SINGLE', 'projectId'
FROM project_query
ON CONFLICT (query_id, order_no) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator,
    value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name;

UPDATE lowcode_model SET version = version + 1, update_time = CURRENT_TIMESTAMP
WHERE model_code = 'iotProduct';
