INSERT INTO lowcode_model (
    id, create_time, update_time, model_code, name, package_name, class_name, table_name,
    model_type, status, version, target_module, entity_config, route_config, remark
)
VALUES (
    -202608210091001,
    TIMESTAMP '2026-08-21 09:10:00',
    TIMESTAMP '2026-08-21 09:10:00',
    'agentConversation',
    '智能体会话',
    'site.addzero.biz.system.agent',
    'StoredAgentConversation',
    'platform_agent_conversation',
    'ENTITY',
    1,
    1,
    ':lib:biz:system-agent',
    '{
      "sourceMode":"EXISTING",
      "sourceQualifiedName":"site.addzero.biz.system.agent.StoredAgentConversation"
    }'::jsonb,
    '{
      "packageName":"site.addzero.biz.system.agent",
      "qualifiedName":"site.addzero.biz.system.agent.StoredAgentConversation",
      "className":"StoredAgentConversation",
      "description":"智能体会话内部持久化能力。",
      "path":"/agent/conversations",
      "generateController":false,
      "authenticated":true,
      "aliasPaths":[],
      "fetchPaths":[],
      "excludePaths":[],
      "enabledOperations":["CREATE","UPDATE","DELETE_LIST","GET","LIST_BY_CONDITION"],
      "properties":[],
      "queryFields":[]
    }'::jsonb,
    '会话 CRUD 由元数据生成 Service，对外协议继续由 Agent 应用服务适配。'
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
    route_config = EXCLUDED.route_config,
    remark = EXCLUDED.remark;

WITH field_data(order_no, field_code, label, kotlin_type, db_column, required, serialized, natural_key) AS (
    VALUES
      (1, 'externalId', '公共会话标识', 'String', 'external_id', true, false, true),
      (2, 'title', '会话标题', 'String', 'title', true, false, false),
      (3, 'modelId', '模型标识', 'String', 'model_id', false, false, false),
      (4, 'status', '会话状态', 'Int', 'status', true, false, false),
      (5, 'metadata', '会话元数据', 'Map<String, String>', 'metadata', true, true, false)
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, serialized, natural_key
)
SELECT
    -202608210091100 - field_data.order_no,
    TIMESTAMP '2026-08-21 09:10:00',
    TIMESTAMP '2026-08-21 09:10:00',
    model.id,
    field_data.order_no,
    field_data.field_code,
    field_data.label,
    field_data.kotlin_type,
    field_data.db_column,
    field_data.required,
    false,
    false,
    '',
    field_data.serialized,
    field_data.natural_key
FROM field_data
JOIN lowcode_model model ON model.model_code = 'agentConversation'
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
    serialized = EXCLUDED.serialized,
    natural_key = EXCLUDED.natural_key;

UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        CASE
            WHEN EXISTS (
                SELECT 1
                FROM jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::jsonb)) feature
                WHERE feature ->> 'featureCode' = 'systemAgent'
                   OR feature ->> 'targetModule' = ':lib:biz:system-agent'
            )
            THEN (
                SELECT jsonb_agg(
                    CASE
                        WHEN feature.value ->> 'featureCode' = 'systemAgent'
                          OR feature.value ->> 'targetModule' = ':lib:biz:system-agent'
                        THEN feature.value || jsonb_build_object(
                            'featureCode', 'systemAgent',
                            'name', '智能体服务',
                            'description', '智能体会话、配置与持久化能力。',
                            'packageName', 'site.addzero.biz.system.agent',
                            'targetModule', ':lib:biz:system-agent',
                            'modelCodes', (
                                SELECT jsonb_agg(code ORDER BY code)
                                FROM (
                                    SELECT jsonb_array_elements_text(
                                        COALESCE(feature.value -> 'modelCodes', '[]'::jsonb)
                                    ) AS code
                                    UNION SELECT 'agentConversation'
                                ) model_codes
                            ),
                            'dtoCodes', COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb),
                            'contractCodes', COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)
                        )
                        ELSE feature.value
                    END
                    ORDER BY feature.ordinality
                )
                FROM jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::jsonb))
                    WITH ORDINALITY AS feature(value, ordinality)
            )
            ELSE COALESCE(application.definition -> 'features', '[]'::jsonb) || jsonb_build_array(
                jsonb_build_object(
                    'featureCode', 'systemAgent',
                    'name', '智能体服务',
                    'description', '智能体会话、配置与持久化能力。',
                    'packageName', 'site.addzero.biz.system.agent',
                    'targetModule', ':lib:biz:system-agent',
                    'modelCodes', jsonb_build_array('agentConversation'),
                    'dtoCodes', '[]'::jsonb,
                    'contractCodes', '[]'::jsonb
                )
            )
        END,
        true
    ),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 09:10:00';
