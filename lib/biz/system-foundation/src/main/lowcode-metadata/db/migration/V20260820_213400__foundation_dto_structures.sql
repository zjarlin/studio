WITH dto_data(id, dto_code, name, package_name, class_name, kind, visibility, fields, description) AS (
    VALUES
      (
        -202608202134001, 'dictDataPageQuery', '字典数据分页查询', 'site.addzero.biz.system',
        'DictDataPageQuery', 'STRUCTURE', 'PUBLIC',
        $json$[
          {"name":"pageNo","sourcePath":"pageNo","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
          {"name":"pageSize","sourcePath":"pageSize","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
          {"name":"keyword","sourcePath":"keyword","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"status","sourcePath":"status","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true}},
          {"name":"dictType","sourcePath":"dictType","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}}
        ]$json$::JSONB,
        '字典数据分页和条件查询参数。'
      ),
      (
        -202608202134002, 'dictTypePageQuery', '字典类型分页查询', 'site.addzero.biz.system',
        'DictTypePageQuery', 'STRUCTURE', 'PUBLIC',
        $json$[
          {"name":"pageNo","sourcePath":"pageNo","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
          {"name":"pageSize","sourcePath":"pageSize","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
          {"name":"keyword","sourcePath":"keyword","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"status","sourcePath":"status","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true}},
          {"name":"dictType","sourcePath":"dictType","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}}
        ]$json$::JSONB,
        '字典类型分页和条件查询参数。'
      ),
      (
        -202608202134003, 'dictJdbc2EnumOptions', '字典枚举生成选项', 'site.addzero.biz.system',
        'DictJdbc2EnumOptions', 'STRUCTURE', 'PUBLIC',
        $json$[
          {"name":"targetModules","sourcePath":"targetModules","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.system.generated.dto.DictJdbc2EnumTargetModuleOption","arguments":[],"nullable":false}],"nullable":false}},
          {"name":"ownerPackages","sourcePath":"ownerPackages","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}},
          {"name":"outputPackages","sourcePath":"outputPackages","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}},
          {"name":"defaultOutputMode","sourcePath":"defaultOutputMode","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
          {"name":"defaultOutputPackage","sourcePath":"defaultOutputPackage","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}}
        ]$json$::JSONB,
        'jdbc2enum 可选模块、包名和默认输出设置。'
      ),
      (
        -202608202134004, 'dictJdbc2EnumTargetModuleOption', '字典枚举目标模块选项', 'site.addzero.biz.system',
        'DictJdbc2EnumTargetModuleOption', 'STRUCTURE', 'PUBLIC',
        $json$[
          {"name":"value","sourcePath":"value","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
          {"name":"label","sourcePath":"label","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
          {"name":"ownerPackage","sourcePath":"ownerPackage","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
          {"name":"ownerPackages","sourcePath":"ownerPackages","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}},
          {"name":"outputMode","sourcePath":"outputMode","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
          {"name":"outputPackage","sourcePath":"outputPackage","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}}
        ]$json$::JSONB,
        'jdbc2enum 目标模块及其包名输出设置。'
      ),
      (
        -202608202134005, 'foundationPageRequest', '基础数据分页参数', 'site.addzero.biz.system',
        'PageRequest', 'STRUCTURE', 'INTERNAL',
        $json$[
          {"name":"pageNo","sourcePath":"pageNo","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
          {"name":"pageSize","sourcePath":"pageSize","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}}
        ]$json$::JSONB,
        '基础数据路由解析后的分页参数。'
      ),
      (
        -202608202134006, 'postExportQuery', '岗位导出查询', 'site.addzero.biz.system.post',
        'PostExportQuery', 'STRUCTURE', 'INTERNAL',
        $json$[
          {"name":"code","sourcePath":"code","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"name","sourcePath":"name","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"status","sourcePath":"status","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true}}
        ]$json$::JSONB,
        '岗位 Excel 导出的条件查询。'
      )
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
SELECT
    dto_data.id, dto_data.dto_code, dto_data.name, dto_data.package_name, dto_data.class_name,
    dto_data.kind, dto_data.visibility, NULL, 'EXPLICIT', '[]'::JSONB, dto_data.fields,
    ':lib:biz:system-foundation', 1, 1, dto_data.description,
    TIMESTAMP '2026-08-20 21:34:00', TIMESTAMP '2026-08-20 21:34:00'
FROM dto_data
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind,
    visibility = EXCLUDED.visibility,
    source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode,
    excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    update_time = EXCLUDED.update_time;
