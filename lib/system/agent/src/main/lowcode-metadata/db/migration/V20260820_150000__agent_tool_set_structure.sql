INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
VALUES (
    -202608201500001,
    'agentToolSet',
    'Agent 工具集合',
    'site.addzero.platform.agent.koog',
    'AgentToolSet',
    'STRUCTURE',
    NULL,
    'EXPLICIT',
    '[]'::JSONB,
    $json$[
      {
        "name": "registry",
        "sourcePath": "registry",
        "nullability": "NON_NULL",
        "kotlinType": {
          "qualifiedName": "ai.koog.agents.core.tools.ToolRegistry",
          "arguments": [],
          "nullable": false
        }
      },
      {
        "name": "policies",
        "sourcePath": "policies",
        "nullability": "NON_NULL",
        "kotlinType": {
          "qualifiedName": "kotlin.collections.Map",
          "arguments": [
            {"qualifiedName": "kotlin.String", "arguments": [], "nullable": false},
            {
              "qualifiedName": "site.addzero.platform.agent.koog.AgentToolPolicy",
              "arguments": [],
              "nullable": false
            }
          ],
          "nullable": false
        }
      }
    ]$json$::JSONB,
    ':lib:platform:agent',
    1,
    1,
    '由 DTO 编译器生成的工具注册表与策略集合。',
    TIMESTAMP '2026-08-20 15:00:00',
    TIMESTAMP '2026-08-20 15:00:00'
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
