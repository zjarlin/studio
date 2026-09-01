INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
VALUES (
    -202608202130001,
    'tenantSiteSummary',
    '租户站点摘要',
    'site.addzero.biz.system.tenant',
    'TenantSiteSummary',
    'STRUCTURE',
    NULL,
    'EXPLICIT',
    '[]'::JSONB,
    $json$[
      {
        "name": "id",
        "sourcePath": "id",
        "nullability": "NON_NULL",
        "kotlinType": {
          "qualifiedName": "kotlin.Long",
          "arguments": [],
          "nullable": false
        }
      },
      {
        "name": "name",
        "sourcePath": "name",
        "nullability": "NON_NULL",
        "kotlinType": {
          "qualifiedName": "kotlin.String",
          "arguments": [],
          "nullable": false
        }
      }
    ]$json$::JSONB,
    ':lib:biz:system-tenant',
    1,
    1,
    '公开登录初始化所需的最小租户信息。',
    TIMESTAMP '2026-08-20 21:30:00',
    TIMESTAMP '2026-08-20 21:30:00'
)
ON CONFLICT (dto_code) DO UPDATE SET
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
    description = EXCLUDED.description,
    update_time = EXCLUDED.update_time;
