-- 工单根模型使用 JOINED 表继承，四类工单保留各自业务列。
INSERT INTO lowcode_model (
    id, create_time, update_time, model_code, name, package_name, class_name, table_name,
    model_type, status, version, target_module, entity_config, dto_definitions, route_config, remark
)
VALUES (
    -2026081821001,
    TIMESTAMP '2026-08-18 21:00:00',
    TIMESTAMP '2026-08-18 21:00:00',
    'iotWorkOrder',
    'IoT 工单',
    'site.addzero.biz.iot.workorder',
    'IotWorkOrder',
    'iot_work_order',
    'ENTITY',
    1,
    1,
    ':lib:biz:iot',
    jsonb_build_object(
        'sourceMode', 'GENERATED',
        'baseMode', 'DEFAULT',
        'baseModels', '["BASE_ENTITY", "TENANT", "DELETED"]'::JSONB,
        'superTypes', '[]'::JSONB,
        'inheritedProperties', '[]'::JSONB,
        'inheritanceRoot', jsonb_build_object(
            'strategy', 'JOINED',
            'discriminatorField', 'workOrderType',
            'instantiability', 'ABSTRACT',
            'joinedTableDissociateAction', 'LAX'
        )
    ),
    '[]'::JSONB,
    jsonb_build_object(
        'packageName', 'site.addzero.biz.iot.workorder',
        'qualifiedName', 'site.addzero.biz.iot.workorder.generated.IotWorkOrder',
        'className', 'IotWorkOrder',
        'description', 'IoT 工单统一查询入口。',
        'path', '/iot/work-order',
        'aliasPaths', '[]'::JSONB,
        'fetchPaths', '[]'::JSONB,
        'excludePaths', '[]'::JSONB,
        'enabledOperations', '["DELETE", "DELETE_LIST", "GET", "LIST_BY_CONDITION", "PAGE", "SIMPLE_LIST"]'::JSONB,
        'tree', NULL,
        'excel', NULL,
        'properties', '[]'::JSONB,
        'queryFields', '[]'::JSONB,
        'customOperations', '[]'::JSONB,
        'authenticated', true
    ),
    '保养、维修、巡检和故障上报的 Jimmer JOINED 继承根模型。'
)
ON CONFLICT (model_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    table_name = EXCLUDED.table_name,
    model_type = EXCLUDED.model_type,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    target_module = EXCLUDED.target_module,
    entity_config = EXCLUDED.entity_config,
    dto_definitions = EXCLUDED.dto_definitions,
    route_config = EXCLUDED.route_config,
    remark = EXCLUDED.remark;

INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, dict_code, serialized,
    max_length, enum_storage
)
SELECT
    -2026081821010,
    TIMESTAMP '2026-08-18 21:00:00',
    TIMESTAMP '2026-08-18 21:00:00',
    model.id,
    1,
    'workOrderType',
    '工单类型',
    'site.addzero.biz.iot.workorder.IotWorkOrderType',
    'work_order_type',
    true,
    true,
    false,
    'select',
    NULL,
    false,
    32,
    'NAME'
FROM lowcode_model model
WHERE model.model_code = 'iotWorkOrder'
ON CONFLICT (model_id, field_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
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

WITH subtype(model_code, discriminator_value) AS (
    VALUES
        ('iotMaintenanceTask', 'MAINTENANCE'),
        ('iotRepairTask', 'REPAIR'),
        ('iotPatrolTask', 'PATROL'),
        ('iotMalfunction', 'MALFUNCTION')
)
UPDATE lowcode_model model
SET entity_config = (COALESCE(model.entity_config, '{}'::JSONB) - 'inheritanceRoot') || jsonb_build_object(
        'sourceMode', 'GENERATED',
        'baseMode', 'INHERITED',
        'baseModels', '[]'::JSONB,
        'superTypes', '[]'::JSONB,
        'inheritedProperties', '[]'::JSONB,
        'inheritanceSubtype', jsonb_build_object(
            'parentModelCode', 'iotWorkOrder',
            'discriminatorValue', subtype.discriminator_value,
            'instantiability', 'AUTO'
        )
    ),
    update_time = TIMESTAMP '2026-08-18 21:00:00'
FROM subtype
WHERE model.model_code = subtype.model_code;

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code IN ('iotMaintenanceTask', 'iotRepairTask', 'iotPatrolTask', 'iotMalfunction')
  AND field.field_code IN ('deleted', 'tenantId');

WITH root_query(query_code, label, order_no, field_code, query_operator, value_type) AS (
    VALUES
        ('workOrderType', '工单类型', 1, 'workOrderType', 'EQ', 'SINGLE'),
        ('tenantId', '租户编号', 2, 'tenantId', 'EQ', 'SINGLE'),
        ('createTime', '创建时间', 3, 'createTime', 'TIME_RANGE', 'DATETIME_RANGE')
), inserted_queries AS (
    INSERT INTO lowcode_query (
        id, create_time, update_time, model_id, order_no, query_code, label, query_logic
    )
    SELECT
        -2026081821020 - row_number() OVER (ORDER BY root_query.order_no),
        TIMESTAMP '2026-08-18 21:00:00',
        TIMESTAMP '2026-08-18 21:00:00',
        model.id,
        root_query.order_no,
        root_query.query_code,
        root_query.label,
        'AND'
    FROM root_query
    JOIN lowcode_model model ON model.model_code = 'iotWorkOrder'
    ON CONFLICT (model_id, query_code) DO UPDATE SET
        update_time = EXCLUDED.update_time,
        order_no = EXCLUDED.order_no,
        label = EXCLUDED.label,
        query_logic = EXCLUDED.query_logic
    RETURNING id, query_code
)
INSERT INTO lowcode_query_condition (
    id, create_time, update_time, query_id, order_no, field_code, query_operator, value_type, param_name
)
SELECT
    -2026081821040 - row_number() OVER (ORDER BY root_query.order_no),
    TIMESTAMP '2026-08-18 21:00:00',
    TIMESTAMP '2026-08-18 21:00:00',
    query.id,
    1,
    root_query.field_code,
    root_query.query_operator,
    root_query.value_type,
    root_query.query_code
FROM root_query
JOIN inserted_queries query ON query.query_code = root_query.query_code
ON CONFLICT (query_id, order_no) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator,
    value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name;

-- 将工单根模型纳入已有工单功能目录。
WITH target_application AS (
    SELECT definition.id
    FROM application_definition definition
    WHERE EXISTS (
        SELECT 1
        FROM jsonb_array_elements(COALESCE(definition.definition -> 'features', '[]'::JSONB)) feature
        WHERE feature ->> 'targetModule' = ':lib:biz:iot'
    )
), rewritten AS (
    SELECT
        definition.id,
        jsonb_agg(
            CASE
                WHEN feature.value ->> 'featureCode' = 'workorder'
                    THEN jsonb_set(feature.value, '{modelCodes}', '["iotWorkOrder"]'::JSONB, true)
                ELSE feature.value
            END
            ORDER BY feature.ordinality
        ) AS features
    FROM application_definition definition
    JOIN target_application target ON target.id = definition.id
    CROSS JOIN LATERAL jsonb_array_elements(
        COALESCE(definition.definition -> 'features', '[]'::JSONB)
    ) WITH ORDINALITY AS feature(value, ordinality)
    GROUP BY definition.id
)
UPDATE application_definition definition
SET definition = jsonb_set(definition.definition, '{features}', rewritten.features, true),
    version = definition.version + 1,
    update_time = TIMESTAMP '2026-08-18 21:00:00'
FROM rewritten
WHERE definition.id = rewritten.id;
