-- system-sms owned metadata snapshot.
INSERT INTO lowcode_model (
    id, create_time, update_time, model_code, name, package_name, class_name, table_name,
    model_type, status, version, target_module, entity_config, route_config, remark
)
VALUES (
    -20260820213601, TIMESTAMP '2026-08-20 21:36:00', TIMESTAMP '2026-08-20 21:36:00',
    'authSmsCode', 'SMS verification code', 'site.addzero.biz.system.sms',
    'AuthSmsCode', 'system_sms_code', 'ENTITY', 1, 1, ':lib:biz:system-sms',
    '{"sourceMode":"GENERATED","baseMode":"DEFAULT"}'::jsonb,
    '{
      "packageName":"site.addzero.biz.system.sms",
      "qualifiedName":"site.addzero.biz.system.sms.generated.entity.AuthSmsCode",
      "className":"AuthSmsCode",
      "description":"Internal SMS verification code storage.",
      "path":"/system/auth-sms-code",
      "aliasPaths":[],
      "fetchPaths":[],
      "excludePaths":[],
      "enabledOperations":[],
      "properties":[],
      "queryFields":[]
    }'::jsonb,
    'Entity source is generated from versioned lowcode metadata; no CRUD operation is exposed.'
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

WITH field_data(order_no, field_code, label, kotlin_type, db_column, required) AS (
    VALUES
      (1, 'tenantId', 'Tenant ID', 'Long', 'tenant_id', false),
      (2, 'mobile', 'Mobile number', 'String', 'mobile', true),
      (3, 'code', 'Verification code', 'String', 'code', true),
      (4, 'createIp', 'Creation IP', 'String', 'create_ip', true),
      (5, 'scene', 'Verification scene', 'Int', 'scene', true),
      (6, 'todayIndex', 'Daily sequence', 'Int', 'today_index', true),
      (7, 'used', 'Used', 'Boolean', 'used', true),
      (8, 'usedTime', 'Used time', 'java.time.LocalDateTime', 'used_time', false),
      (9, 'usedIp', 'Used IP', 'String', 'used_ip', false)
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control
)
SELECT
    -20260820213620 - row_number() OVER (ORDER BY field_data.order_no),
    TIMESTAMP '2026-08-20 21:36:00', TIMESTAMP '2026-08-20 21:36:00',
    model.id, field_data.order_no, field_data.field_code, field_data.label, field_data.kotlin_type,
    field_data.db_column, field_data.required, false, false, ''
FROM field_data
JOIN lowcode_model model ON model.model_code = 'authSmsCode'
ON CONFLICT (model_id, field_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    kotlin_type = EXCLUDED.kotlin_type,
    db_column = EXCLUDED.db_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    form_control = EXCLUDED.form_control;

UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature.value ->> 'packageName' = 'site.addzero.biz.system.sms'
                         AND feature.value ->> 'targetModule' = ':lib:biz:system-sms'
                    THEN jsonb_set(
                        feature.value,
                        '{modelCodes}',
                        CASE
                            WHEN COALESCE(feature.value -> 'modelCodes', '[]'::jsonb) ? 'authSmsCode'
                            THEN COALESCE(feature.value -> 'modelCodes', '[]'::jsonb)
                            ELSE COALESCE(feature.value -> 'modelCodes', '[]'::jsonb) || '["authSmsCode"]'::jsonb
                        END
                    )
                    ELSE feature.value
                END
                ORDER BY feature.ordinality
            )
            FROM jsonb_array_elements(application.definition -> 'features')
                WITH ORDINALITY AS feature(value, ordinality)
        )
    ),
    update_time = TIMESTAMP '2026-08-20 21:36:00'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(application.definition -> 'features') AS feature(value)
    WHERE feature.value ->> 'packageName' = 'site.addzero.biz.system.sms'
      AND feature.value ->> 'targetModule' = ':lib:biz:system-sms'
);
