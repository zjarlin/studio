-- 工单根模型统一承载列表所需的编号、标题、状态和设备，子类型只保留领域专属字段。
WITH field_data(
    id, order_no, field_code, label, kotlin_type, db_column,
    form_control, dict_code, max_length, enum_storage
) AS (
    VALUES
        (-2026081902001, 2, 'orderNo', '工单编号', 'String', 'order_no', 'input', NULL, 255, NULL),
        (-2026081902002, 3, 'title', '工单标题', 'String', 'title', 'input', NULL, 500, NULL),
        (
            -2026081902003,
            4,
            'workOrderStatus',
            '工单状态',
            'site.addzero.biz.iot.workorder.IotWorkOrderStatus',
            'status',
            'select',
            'iot_work_order_status',
            NULL,
            'ORDINAL'
        )
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, dict_code, serialized,
    max_length, enum_storage
)
SELECT
    field_data.id,
    TIMESTAMP '2026-08-19 02:00:00',
    TIMESTAMP '2026-08-19 02:00:00',
    model.id,
    field_data.order_no,
    field_data.field_code,
    field_data.label,
    field_data.kotlin_type,
    field_data.db_column,
    false,
    true,
    false,
    field_data.form_control,
    field_data.dict_code,
    false,
    field_data.max_length,
    field_data.enum_storage
FROM field_data
JOIN lowcode_model model ON model.model_code = 'iotWorkOrder'
ON CONFLICT (model_id, field_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    kotlin_type = EXCLUDED.kotlin_type,
    db_column = EXCLUDED.db_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    form_control = EXCLUDED.form_control,
    dict_code = EXCLUDED.dict_code,
    serialized = EXCLUDED.serialized,
    max_length = EXCLUDED.max_length,
    enum_storage = EXCLUDED.enum_storage;

INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, mapped_by, required, list_visible, form_visible, dissociate_action
)
SELECT
    -2026081902010,
    TIMESTAMP '2026-08-19 02:00:00',
    TIMESTAMP '2026-08-19 02:00:00',
    source.id,
    100,
    'device',
    '设备',
    'MANY_TO_ONE',
    target.id,
    'device_id',
    NULL,
    false,
    true,
    false,
    'NONE'
FROM lowcode_model source
JOIN lowcode_model target ON target.model_code = 'iotDevice'
WHERE source.model_code = 'iotWorkOrder'
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_column = EXCLUDED.join_column,
    mapped_by = EXCLUDED.mapped_by,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    dissociate_action = EXCLUDED.dissociate_action;

-- 旧子类型字段作为 API 兼容别名，由批量 Resolver 从根字段计算。
UPDATE lowcode_model
SET entity_config = jsonb_set(
        COALESCE(entity_config, '{}'::JSONB),
        '{transientProperties}',
        COALESCE(
            (
                SELECT jsonb_agg(property.value ORDER BY property.ordinality)
                FROM jsonb_array_elements(
                    COALESCE(entity_config -> 'transientProperties', '[]'::JSONB)
                ) WITH ORDINALITY AS property(value, ordinality)
                WHERE property.value ->> 'propertyCode' <> 'taskStatus'
            ),
            '[]'::JSONB
        ) || $json$[
          {
            "propertyCode":"taskStatus",
            "label":"保养任务状态",
            "kotlinType":"site.addzero.biz.iot.workorder.IotWorkOrderStatus",
            "kind":"RESOLVER",
            "nullable":true,
            "description":"兼容旧保养任务接口的状态字段。",
            "dictionaryCode":"iot_work_order_status"
          }
        ]$json$::JSONB,
        true
    ),
    update_time = TIMESTAMP '2026-08-19 02:00:00'
WHERE model_code = 'iotMaintenanceTask';

UPDATE lowcode_model
SET entity_config = jsonb_set(
        COALESCE(entity_config, '{}'::JSONB),
        '{transientProperties}',
        COALESCE(
            (
                SELECT jsonb_agg(property.value ORDER BY property.ordinality)
                FROM jsonb_array_elements(
                    COALESCE(entity_config -> 'transientProperties', '[]'::JSONB)
                ) WITH ORDINALITY AS property(value, ordinality)
                WHERE property.value ->> 'propertyCode' <> 'taskStatus'
            ),
            '[]'::JSONB
        ) || $json$[
          {
            "propertyCode":"taskStatus",
            "label":"任务状态编码",
            "kotlinType":"Int",
            "kind":"RESOLVER",
            "nullable":true,
            "description":"兼容旧维修任务接口的状态字段。",
            "dictionaryCode":"iot_work_order_status"
          }
        ]$json$::JSONB,
        true
    ),
    update_time = TIMESTAMP '2026-08-19 02:00:00'
WHERE model_code = 'iotRepairTask';

UPDATE lowcode_model
SET entity_config = jsonb_set(
        COALESCE(entity_config, '{}'::JSONB),
        '{transientProperties}',
        COALESCE(
            (
                SELECT jsonb_agg(property.value ORDER BY property.ordinality)
                FROM jsonb_array_elements(
                    COALESCE(entity_config -> 'transientProperties', '[]'::JSONB)
                ) WITH ORDINALITY AS property(value, ordinality)
                WHERE property.value ->> 'propertyCode' NOT IN ('status', 'taskNo')
            ),
            '[]'::JSONB
        ) || $json$[
          {
            "propertyCode":"status",
            "label":"巡检任务状态",
            "kotlinType":"Int",
            "kind":"RESOLVER",
            "nullable":false,
            "description":"兼容旧巡检任务接口的状态字段。",
            "dictionaryCode":"iot_work_order_status"
          },
          {
            "propertyCode":"taskNo",
            "label":"巡检任务编号",
            "kotlinType":"String",
            "kind":"RESOLVER",
            "nullable":true,
            "description":"兼容旧巡检任务接口的编号字段。"
          }
        ]$json$::JSONB,
        true
    ),
    update_time = TIMESTAMP '2026-08-19 02:00:00'
WHERE model_code = 'iotPatrolTask';

UPDATE lowcode_model
SET entity_config = jsonb_set(
        COALESCE(entity_config, '{}'::JSONB),
        '{transientProperties}',
        COALESCE(
            (
                SELECT jsonb_agg(property.value ORDER BY property.ordinality)
                FROM jsonb_array_elements(
                    COALESCE(entity_config -> 'transientProperties', '[]'::JSONB)
                ) WITH ORDINALITY AS property(value, ordinality)
                WHERE property.value ->> 'propertyCode' <> 'taskStatus'
            ),
            '[]'::JSONB
        ) || $json$[
          {
            "propertyCode":"taskStatus",
            "label":"由统一工单状态映射出的故障处理状态",
            "kotlinType":"String",
            "kind":"RESOLVER",
            "nullable":true,
            "description":"兼容旧故障上报接口的状态字段。",
            "dictionaryCode":"iot_malfunction_task_status"
          }
        ]$json$::JSONB,
        true
    ),
    update_time = TIMESTAMP '2026-08-19 02:00:00'
WHERE model_code = 'iotMalfunction';

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND (model.model_code, field.field_code) IN (
      ('iotMaintenanceTask', 'orderNo'),
      ('iotMaintenanceTask', 'taskStatus'),
      ('iotMalfunction', 'orderNo'),
      ('iotPatrolTask', 'status'),
      ('iotPatrolTask', 'taskNo'),
      ('iotPatrolTask', 'title'),
      ('iotRepairTask', 'taskStatus')
  );

DELETE FROM lowcode_relation relation
USING lowcode_model model
WHERE relation.model_id = model.id
  AND model.model_code IN ('iotMalfunction', 'iotPatrolTask')
  AND relation.relation_code = 'device';

-- 旧查询参数名不变，条件统一指向根模型属性。
UPDATE lowcode_query_condition condition
SET field_code = mapping.canonical_field,
    update_time = TIMESTAMP '2026-08-19 02:00:00'
FROM lowcode_query query
JOIN lowcode_model model ON model.id = query.model_id
JOIN (
    VALUES
        ('iotMaintenanceTask', 'taskStatus', 'workOrderStatus'),
        ('iotRepairTask', 'taskStatus', 'workOrderStatus'),
        ('iotPatrolTask', 'status', 'workOrderStatus'),
        ('iotPatrolTask', 'taskNo', 'orderNo'),
        ('iotMalfunction', 'taskStatus', 'workOrderStatus')
) AS mapping(model_code, query_code, canonical_field)
    ON mapping.model_code = model.model_code
   AND mapping.query_code = query.query_code
WHERE condition.query_id = query.id;

WITH query_data(id, order_no, query_code, label, query_logic) AS (
    VALUES
        (-2026081902020, 1, 'keyword', '关键词', 'OR'),
        (-2026081902021, 2, 'status', '工单状态', 'AND'),
        (-2026081902022, 3, 'deviceId', '设备编号', 'AND')
)
INSERT INTO lowcode_query (
    id, create_time, update_time, model_id, order_no, query_code, label, query_logic
)
SELECT
    query_data.id,
    TIMESTAMP '2026-08-19 02:00:00',
    TIMESTAMP '2026-08-19 02:00:00',
    model.id,
    query_data.order_no,
    query_data.query_code,
    query_data.label,
    query_data.query_logic
FROM query_data
JOIN lowcode_model model ON model.model_code = 'iotWorkOrder'
ON CONFLICT (model_id, query_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    query_logic = EXCLUDED.query_logic;

WITH condition_data(id, query_code, order_no, field_code, query_operator, value_type, param_name) AS (
    VALUES
        (-2026081902030, 'keyword', 1, 'orderNo', 'KEYWORD', 'SINGLE', 'keyword'),
        (-2026081902031, 'keyword', 2, 'title', 'KEYWORD', 'SINGLE', 'keyword'),
        (-2026081902032, 'status', 1, 'workOrderStatus', 'EQ', 'SINGLE', 'status'),
        (-2026081902033, 'deviceId', 1, 'deviceId', 'EQ', 'SINGLE', 'deviceId')
)
INSERT INTO lowcode_query_condition (
    id, create_time, update_time, query_id, order_no, field_code, query_operator, value_type, param_name
)
SELECT
    condition_data.id,
    TIMESTAMP '2026-08-19 02:00:00',
    TIMESTAMP '2026-08-19 02:00:00',
    query.id,
    condition_data.order_no,
    condition_data.field_code,
    condition_data.query_operator,
    condition_data.value_type,
    condition_data.param_name
FROM condition_data
JOIN lowcode_query query ON query.query_code = condition_data.query_code
JOIN lowcode_model model ON model.id = query.model_id AND model.model_code = 'iotWorkOrder'
ON CONFLICT (query_id, order_no) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator,
    value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name;

UPDATE lowcode_query query
SET order_no = ordering.order_no,
    update_time = TIMESTAMP '2026-08-19 02:00:00'
FROM lowcode_model model
JOIN (
    VALUES
        ('workOrderType', 4),
        ('tenantId', 5),
        ('createTime', 6)
) AS ordering(query_code, order_no) ON true
WHERE query.model_id = model.id
  AND model.model_code = 'iotWorkOrder'
  AND query.query_code = ordering.query_code;

UPDATE lowcode_model
SET route_config = jsonb_set(
        COALESCE(route_config, '{}'::JSONB),
        '{fetchPaths}',
        '["device.*", "deviceId"]'::JSONB,
        true
    ),
    update_time = TIMESTAMP '2026-08-19 02:00:00'
WHERE model_code = 'iotWorkOrder';
