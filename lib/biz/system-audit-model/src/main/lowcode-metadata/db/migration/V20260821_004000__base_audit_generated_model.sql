INSERT INTO lowcode_model (
    id, create_time, update_time, model_code, name, package_name, class_name, table_name,
    model_type, status, version, target_module, entity_config, route_config, remark
)
VALUES (
    -202608210040001, TIMESTAMP '2026-08-21 00:40:00', TIMESTAMP '2026-08-21 00:40:00',
    'baseAudit', '用户审计关联', 'site.addzero.platform.persistence.model', 'BaseAudit',
    'base_audit', 'MAPPED_SUPERCLASS', 1, 1, ':lib:biz:system-audit-model',
    '{"sourceMode":"GENERATED","baseMode":"INHERITED","superTypes":[],"inheritedProperties":[]}'::jsonb,
    NULL,
    '绑定系统用户的创建人与更新人能力，由模型元数据生成。'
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

WITH relation_data(id, order_no, relation_code, label, join_column) AS (
    VALUES
      (-202608210040101, 1, 'updater', '更新人', 'updater'),
      (-202608210040102, 2, 'creator', '创建人', 'creator')
)
INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, mapped_by, join_table, join_table_join_column,
    join_table_inverse_column, required, list_visible, form_visible, dissociate_action
)
SELECT
    relation_data.id, TIMESTAMP '2026-08-21 00:40:00', TIMESTAMP '2026-08-21 00:40:00',
    source.id, relation_data.order_no, relation_data.relation_code, relation_data.label, 'MANY_TO_ONE',
    target.id, relation_data.join_column, NULL, NULL, NULL, NULL, false, false, false, 'NONE'
FROM relation_data
JOIN lowcode_model source ON source.model_code = 'baseAudit'
JOIN lowcode_model target ON target.model_code = 'systemUser'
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

UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        CASE
            WHEN EXISTS (
                SELECT 1
                FROM jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::jsonb)) feature
                WHERE feature ->> 'featureCode' = 'auditModel'
                   OR feature ->> 'packageName' = 'site.addzero.platform.persistence.model'
            )
            THEN (
                SELECT jsonb_agg(
                    CASE
                        WHEN feature.value ->> 'featureCode' = 'auditModel'
                          OR feature.value ->> 'packageName' = 'site.addzero.platform.persistence.model'
                        THEN feature.value || jsonb_build_object(
                            'featureCode', 'auditModel',
                            'name', '用户审计模型',
                            'description', '跨业务实体复用的创建人和更新人关联。',
                            'packageName', 'site.addzero.platform.persistence.model',
                            'targetModule', ':lib:biz:system-audit-model',
                            'modelCodes', (
                                SELECT jsonb_agg(code ORDER BY code)
                                FROM (
                                    SELECT jsonb_array_elements_text(
                                        COALESCE(feature.value -> 'modelCodes', '[]'::jsonb)
                                    ) AS code
                                    UNION SELECT 'baseAudit'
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
                    'featureCode', 'auditModel',
                    'name', '用户审计模型',
                    'description', '跨业务实体复用的创建人和更新人关联。',
                    'packageName', 'site.addzero.platform.persistence.model',
                    'targetModule', ':lib:biz:system-audit-model',
                    'modelCodes', jsonb_build_array('baseAudit'),
                    'dtoCodes', '[]'::jsonb,
                    'contractCodes', '[]'::jsonb
                )
            )
        END,
        true
    ),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 00:40:00';
