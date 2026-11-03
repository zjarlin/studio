-- 图元设备页的左侧产品树选中产品后，用 productId 收窄右表。
-- 设备列表历史上只有名称/序列号/分类三个条件，产品条件在契约重建时丢失；
-- 这里按幂等方式补回，保留既有条件的展示顺序，只追加一条编号过滤。
WITH query_row AS (
    INSERT INTO ${studioSchema}.lowcode_query (
        id, create_time, update_time, model_id, order_no, query_code, label, query_logic
    )
    SELECT -20261023120001, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, model.id,
           100, 'productId', '所属产品编号', 'AND'
    FROM ${studioSchema}.lowcode_model model
    WHERE model.model_code = 'iotDevice'
    ON CONFLICT (model_id, query_code) DO UPDATE SET
        update_time = EXCLUDED.update_time,
        label = EXCLUDED.label,
        query_logic = EXCLUDED.query_logic
    RETURNING id
)
INSERT INTO ${studioSchema}.lowcode_query_condition (
    id, create_time, update_time, query_id, order_no, field_code,
    query_operator, value_type, param_name
)
SELECT -20261023120002, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, id, 1, 'productId',
       'EQ', 'SINGLE', 'productId'
FROM query_row
ON CONFLICT (query_id, order_no) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator,
    value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name;

UPDATE ${studioSchema}.lowcode_model
SET version = version + 1,
    update_time = CURRENT_TIMESTAMP
WHERE model_code = 'iotDevice';
