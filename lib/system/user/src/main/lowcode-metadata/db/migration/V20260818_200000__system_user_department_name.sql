-- 部门名称由用户的部门关联统一推导，不在用户表中重复存储。
UPDATE lowcode_model model
SET entity_config = jsonb_set(
        COALESCE(model.entity_config, '{}'::JSONB),
        '{formulaProperties}',
        COALESCE(
            (
                SELECT jsonb_agg(property ORDER BY property ->> 'propertyCode')
                FROM jsonb_array_elements(
                    COALESCE(model.entity_config -> 'formulaProperties', '[]'::JSONB)
                ) property
                WHERE property ->> 'propertyCode' <> 'deptName'
            ),
            '[]'::JSONB
        ) || $json$[
          {
            "propertyCode":"deptName",
            "label":"部门名称",
            "kotlinType":"String",
            "kind":"KOTLIN",
            "expression":"depts.mapNotNull(SystemDept::name).joinToString()",
            "dependencies":["depts.name"],
            "nullable":false,
            "description":"用户所属部门名称，多个部门以逗号分隔。"
          }
        ]$json$::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-08-18 20:00:00',
    version = model.version + 1
WHERE model.model_code = 'systemUser';
