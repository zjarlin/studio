INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
VALUES (
    -202608200830001,
    'roleMessagePublish',
    '按角色发布站内消息命令',
    'site.addzero.biz.system.message',
    'RoleMessagePublishCommand',
    'INPUT',
    NULL,
    'EXPLICIT',
    '[]'::JSONB,
    '[
      {
        "name": "roleCodes",
        "sourcePath": "roleCodes",
        "nullability": "NON_NULL",
        "schema": {"type": "array", "items": {"type": "string"}},
        "validations": [
          {"code": "notEmpty", "message": "角色消息接收角色不能为空"},
          {"code": "noBlankElements", "message": "角色编码不能为空"}
        ]
      },
      {
        "name": "type",
        "sourcePath": "type",
        "nullability": "NON_NULL",
        "schema": {"type": "string"},
        "validations": [{"code": "notBlank", "message": "消息类型不能为空"}]
      },
      {
        "name": "sourceId",
        "sourcePath": "sourceId",
        "nullability": "NULLABLE",
        "schema": {"type": "integer", "format": "int64"}
      },
      {
        "name": "title",
        "sourcePath": "title",
        "nullability": "NON_NULL",
        "schema": {"type": "string"},
        "validations": [{"code": "notBlank", "message": "消息标题不能为空"}]
      },
      {
        "name": "content",
        "sourcePath": "content",
        "nullability": "NON_NULL",
        "schema": {"type": "string"},
        "validations": [{"code": "notBlank", "message": "消息内容不能为空"}]
      },
      {
        "name": "params",
        "sourcePath": "params",
        "nullability": "NON_NULL",
        "schema": {"type": "object"}
      },
      {
        "name": "urgentStatus",
        "sourcePath": "urgentStatus",
        "nullability": "NULLABLE",
        "schema": {"type": "string"}
      },
      {
        "name": "actorUserId",
        "sourcePath": "actorUserId",
        "nullability": "NULLABLE",
        "schema": {"type": "integer", "format": "int64"}
      },
      {
        "name": "tenantId",
        "sourcePath": "tenantId",
        "nullability": "NULLABLE",
        "schema": {"type": "integer", "format": "int64"}
      }
    ]'::JSONB,
    ':lib:biz:system-message',
    1,
    1,
    '在调用方当前事务内向角色成员发布站内消息。',
    TIMESTAMP '2026-08-20 08:30:00',
    TIMESTAMP '2026-08-20 08:30:00'
)
ON CONFLICT (dto_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind,
    source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode,
    excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description;

UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature.value ->> 'packageName' = 'site.addzero.biz.system.message' THEN
                        jsonb_set(
                            feature.value,
                            '{dtoCodes}',
                            (
                                SELECT jsonb_agg(dto_code ORDER BY dto_code)
                                FROM (
                                    SELECT jsonb_array_elements_text(
                                        COALESCE(feature.value -> 'dtoCodes', '[]'::JSONB)
                                    ) AS dto_code
                                    UNION
                                    SELECT 'roleMessagePublish'
                                ) dto_codes
                            ),
                            true
                        )
                    ELSE feature.value
                END
                ORDER BY feature.ordinality
            )
            FROM jsonb_array_elements(application.definition -> 'features')
                WITH ORDINALITY AS feature(value, ordinality)
        )
    ),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-20 08:30:00'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(application.definition -> 'features') feature
    WHERE feature ->> 'packageName' = 'site.addzero.biz.system.message'
      AND NOT (COALESCE(feature -> 'dtoCodes', '[]'::JSONB) ? 'roleMessagePublish')
);
