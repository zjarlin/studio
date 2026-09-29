WITH query_data(id, order_no, query_code, label) AS (
    VALUES
        (-20260903154501, 100, 'projectId', '所属项目编号'),
        (-20260903154502, 101, 'categoryId', '设备分类编号')
), upserted_queries AS (
    INSERT INTO lowcode_query (
        id, create_time, update_time, model_id, order_no, query_code, label, query_logic
    )
    SELECT
        query_data.id,
        TIMESTAMP '2026-09-03 15:45:00',
        TIMESTAMP '2026-09-03 15:45:00',
        model.id,
        query_data.order_no,
        query_data.query_code,
        query_data.label,
        'AND'
    FROM query_data
    JOIN lowcode_model model ON model.model_code = 'iotDevice'
    ON CONFLICT (model_id, query_code) DO UPDATE SET
        update_time = EXCLUDED.update_time,
        order_no = EXCLUDED.order_no,
        label = EXCLUDED.label,
        query_logic = EXCLUDED.query_logic
    RETURNING id, query_code
), condition_data(id, query_code, field_code, param_name) AS (
    VALUES
        (-20260903154511, 'projectId', 'projectId', 'projectId'),
        (-20260903154512, 'categoryId', 'categoryIds', 'categoryId')
)
INSERT INTO lowcode_query_condition (
    id, create_time, update_time, query_id, order_no, field_code,
    query_operator, value_type, param_name
)
SELECT
    condition_data.id,
    TIMESTAMP '2026-09-03 15:45:00',
    TIMESTAMP '2026-09-03 15:45:00',
    query.id,
    1,
    condition_data.field_code,
    'EQ',
    'SINGLE',
    condition_data.param_name
FROM condition_data
JOIN upserted_queries query ON query.query_code = condition_data.query_code
ON CONFLICT (query_id, order_no) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator,
    value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name;

UPDATE lowcode_model
SET update_time = TIMESTAMP '2026-09-03 15:45:00',
    version = version + 1
WHERE model_code = 'iotDevice';
