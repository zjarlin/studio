WITH dto_data(
    id, dto_code, name, class_name, fields, description
) AS (
    VALUES
      (
        -202608202131001,
        'areaMoveCommand',
        '地区移动命令',
        'AreaMoveCommand',
        $json$[
          {
            "name":"sourceId",
            "sourcePath":"sourceId",
            "nullability":"NON_NULL",
            "kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}
          },
          {
            "name":"targetId",
            "sourcePath":"targetId",
            "nullability":"NON_NULL",
            "kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}
          },
          {
            "name":"dropType",
            "sourcePath":"dropType",
            "nullability":"NON_NULL",
            "kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}
          }
        ]$json$::JSONB,
        '地区树节点拖拽移动命令。'
      ),
      (
        -202608202131002,
        'areaChangeParentCommand',
        '地区变更父节点命令',
        'AreaChangeParentCommand',
        $json$[
          {
            "name":"nodeId",
            "sourcePath":"nodeId",
            "nullability":"NON_NULL",
            "kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}
          },
          {
            "name":"parentId",
            "sourcePath":"parentId",
            "nullability":"NULLABLE",
            "kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}
          }
        ]$json$::JSONB,
        '地区树节点变更父节点命令。'
      )
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
SELECT
    dto_data.id,
    dto_data.dto_code,
    dto_data.name,
    'site.addzero.biz.system.area',
    dto_data.class_name,
    'STRUCTURE',
    NULL,
    'EXPLICIT',
    '[]'::JSONB,
    dto_data.fields,
    ':lib:biz:system-area',
    1,
    1,
    dto_data.description,
    TIMESTAMP '2026-08-20 21:31:00',
    TIMESTAMP '2026-08-20 21:31:00'
FROM dto_data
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
