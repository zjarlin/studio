WITH relation_data(
    id, model_code, order_no, relation_code, label, target_model_code,
    join_table, join_column, inverse_column
) AS (
    VALUES
        (-20260825110001, 'iotProduct', 102, 'thingModels', '产品物模型', 'iotThingModel', 'iot_product_thing_model', 'product_id', 'thing_model_id'),
        (-20260825110002, 'iotDevice', 106, 'thingModels', '设备直接物模型', 'iotThingModel', 'iot_device_thing_model', 'device_id', 'thing_model_id')
)
INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label,
    relation_type, target_model_id, join_column, mapped_by, join_table,
    join_table_join_column, join_table_inverse_column, required,
    list_visible, form_visible
)
SELECT
    relation_data.id,
    TIMESTAMP '2026-08-25 11:00:00',
    TIMESTAMP '2026-08-25 11:00:00',
    source.id,
    relation_data.order_no,
    relation_data.relation_code,
    relation_data.label,
    'MANY_TO_MANY',
    target.id,
    NULL,
    NULL,
    relation_data.join_table,
    relation_data.join_column,
    relation_data.inverse_column,
    FALSE,
    TRUE,
    TRUE
FROM relation_data
JOIN lowcode_model source ON source.model_code = relation_data.model_code
JOIN lowcode_model target ON target.model_code = relation_data.target_model_code
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_column = EXCLUDED.join_column,
    mapped_by = EXCLUDED.mapped_by,
    join_table = EXCLUDED.join_table,
    join_table_join_column = EXCLUDED.join_table_join_column,
    join_table_inverse_column = EXCLUDED.join_table_inverse_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible;

DELETE FROM lowcode_relation relation
USING lowcode_model model
WHERE relation.model_id = model.id
  AND model.model_code = 'iotThingModel'
  AND relation.relation_code IN ('product', 'device');

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND (
      (model.model_code IN ('iotProduct', 'iotDevice') AND field.field_code IN ('thingModels', 'thingModelIds'))
      OR (model.model_code = 'iotThingModel' AND field.field_code IN ('product', 'productId', 'device', 'deviceId'))
  );

DELETE FROM lowcode_query_condition condition
USING lowcode_query query, lowcode_model model
WHERE condition.query_id = query.id
  AND query.model_id = model.id
  AND model.model_code = 'iotThingModel'
  AND condition.field_code IN ('product', 'productId', 'device', 'deviceId');

DELETE FROM lowcode_query query
USING lowcode_model model
WHERE query.model_id = model.id
  AND model.model_code = 'iotThingModel'
  AND NOT EXISTS (
      SELECT 1
      FROM lowcode_query_condition condition
      WHERE condition.query_id = query.id
  );

UPDATE lowcode_model model
SET name = 'IoT 物模型',
    route_config = JSONB_SET(
        JSONB_SET(
            COALESCE(route_config, '{}'::JSONB),
            '{description}',
            TO_JSONB('可被多个产品和设备复用的属性、事件与服务定义。'::TEXT),
            TRUE
        ),
        '{fetchPaths}',
        (
            SELECT COALESCE(JSONB_AGG(path ORDER BY path), '[]'::JSONB)
            FROM (
                SELECT DISTINCT existing.path
                FROM JSONB_ARRAY_ELEMENTS_TEXT(
                    COALESCE(model.route_config -> 'fetchPaths', '[]'::JSONB)
                ) AS existing(path)
                WHERE existing.path NOT IN ('product', 'productId', 'device', 'deviceId')
                  AND existing.path NOT LIKE 'product.%'
                  AND existing.path NOT LIKE 'device.%'
            ) paths
        ),
        TRUE
    ),
    remark = '物模型是可复用定义；产品和设备通过中间表关联，节点的协议映射由 IotThingBinding 保存。',
    update_time = TIMESTAMP '2026-08-25 11:00:00',
    version = version + 1
WHERE model_code = 'iotThingModel';

UPDATE library_feature feature
SET description = '可被多个产品和设备复用的属性、服务和事件物模型。',
    update_time = TIMESTAMP '2026-08-25 11:00:00'
FROM library_definition library
WHERE feature.library_id = library.id
  AND library.spec ->> 'dependency' = '//lib/biz/iot'
  AND feature.feature_code = 'thing';
