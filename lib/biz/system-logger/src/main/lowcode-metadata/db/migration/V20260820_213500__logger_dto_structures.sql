WITH dto_data(id, dto_code, name, class_name, kind, visibility, fields, description) AS (
    VALUES
      (
        -202608202135001, 'operateLogPageRow', '操作日志分页行', 'OperateLogPageRow', 'OUTPUT', 'PUBLIC',
        $json$[
          {"name":"id","sourcePath":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"操作日志编号。"},"annotations":[{"qualifiedName":"tools.jackson.databind.annotation.JsonSerialize","useSiteTarget":"GET","arguments":[{"name":"using","kind":"CLASS","value":"tools.jackson.databind.ser.std.ToStringSerializer"}]}]},
          {"name":"operateTime","sourcePath":"operateTime","nullability":"NON_NULL","schema":{"type":"string","description":"操作时间。"}},
          {"name":"operator","sourcePath":"operator","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"操作用户编号。"},"annotations":[{"qualifiedName":"tools.jackson.databind.annotation.JsonSerialize","useSiteTarget":"GET","arguments":[{"name":"using","kind":"CLASS","value":"tools.jackson.databind.ser.std.ToStringSerializer"}]}]},
          {"name":"subType","sourcePath":"subType","nullability":"NON_NULL","schema":{"type":"string","description":"操作子类型。"}},
          {"name":"type","sourcePath":"type","nullability":"NON_NULL","schema":{"type":"string","description":"操作类型。"}},
          {"name":"action","sourcePath":"action","nullability":"NON_NULL","schema":{"type":"string","description":"操作内容。"}},
          {"name":"extra","sourcePath":"extra","nullability":"NULLABLE","schema":{"typeRef":{"dtoCode":"operateLogExtra"},"description":"操作扩展信息。"}},
          {"name":"userIp","sourcePath":"userIp","nullability":"NULLABLE","schema":{"type":"string","description":"用户 IP。"}}
        ]$json$::JSONB,
        '操作日志分页响应行。'
      ),
      (
        -202608202135002, 'loginLogPageRow', '登录日志分页行', 'LoginLogPageRow', 'OUTPUT', 'PUBLIC',
        $json$[
          {"name":"id","sourcePath":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"登录日志编号。"},"annotations":[{"qualifiedName":"tools.jackson.databind.annotation.JsonSerialize","useSiteTarget":"GET","arguments":[{"name":"using","kind":"CLASS","value":"tools.jackson.databind.ser.std.ToStringSerializer"}]}]},
          {"name":"username","sourcePath":"username","nullability":"NULLABLE","schema":{"type":"string","description":"登录账号。"}},
          {"name":"loginTime","sourcePath":"loginTime","nullability":"NON_NULL","schema":{"type":"string","description":"登录时间。"}},
          {"name":"loginIp","sourcePath":"loginIp","nullability":"NON_NULL","schema":{"type":"string","description":"登录 IP。"}},
          {"name":"result","sourcePath":"result","nullability":"NON_NULL","schema":{"type":"string","description":"登录结果。"}}
        ]$json$::JSONB,
        '登录日志分页响应行。'
      ),
      (
        -202608202135003, 'operateLogExtra', '操作日志扩展信息', 'OperateLogExtra', 'OUTPUT', 'PUBLIC',
        $json$[
          {"name":"result","sourcePath":"result","nullability":"NULLABLE","schema":{"type":"string","description":"操作结果。"},"defaultValue":{"kind":"NULL"}},
          {"name":"resultDesc","sourcePath":"resultDesc","nullability":"NULLABLE","schema":{"type":"string","description":"操作结果说明。"},"defaultValue":{"kind":"NULL"}},
          {"name":"operatorUsername","sourcePath":"operatorUsername","nullability":"NULLABLE","schema":{"type":"string","description":"操作用户名称。"},"defaultValue":{"kind":"NULL"}},
          {"name":"operationType","sourcePath":"operationType","nullability":"NULLABLE","schema":{"type":"string","description":"操作类型。"},"defaultValue":{"kind":"NULL"}},
          {"name":"operationTypeDesc","sourcePath":"operationTypeDesc","nullability":"NULLABLE","schema":{"type":"string","description":"操作类型说明。"},"defaultValue":{"kind":"NULL"}},
          {"name":"operationObject","sourcePath":"operationObject","nullability":"NULLABLE","schema":{"type":"string","description":"操作对象。"},"defaultValue":{"kind":"NULL"}},
          {"name":"sourceType","sourcePath":"sourceType","nullability":"NULLABLE","schema":{"type":"string","description":"来源类型。"},"defaultValue":{"kind":"NULL"}},
          {"name":"sourceId","sourcePath":"sourceId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"来源编号。"},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"tools.jackson.databind.annotation.JsonSerialize","useSiteTarget":"GET","arguments":[{"name":"using","kind":"CLASS","value":"tools.jackson.databind.ser.std.ToStringSerializer"}]}]},
          {"name":"occurredAt","sourcePath":"occurredAt","nullability":"NULLABLE","schema":{"type":"string","description":"发生时间。"},"defaultValue":{"kind":"NULL"}},
          {"name":"params","sourcePath":"params","nullability":"NON_NULL","schema":{"type":"object","description":"操作参数。"},"defaultValue":{"kind":"EMPTY_MAP"}},
          {"name":"attributes","sourcePath":"attributes","nullability":"NON_NULL","schema":{"type":"object","description":"操作属性。"},"defaultValue":{"kind":"EMPTY_MAP"}},
          {"name":"error","sourcePath":"error","nullability":"NULLABLE","schema":{"type":"string","description":"错误信息。"},"defaultValue":{"kind":"NULL"}}
        ]$json$::JSONB,
        '操作日志记录的结构化扩展信息。'
      ),
      (
        -202608202135004, 'loggerPageRequest', '日志分页参数', 'PageRequest', 'STRUCTURE', 'INTERNAL',
        $json$[
          {"name":"pageNo","sourcePath":"pageNo","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
          {"name":"pageSize","sourcePath":"pageSize","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}}
        ]$json$::JSONB,
        '日志路由解析后的分页参数。'
      )
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
SELECT
    dto_data.id, dto_data.dto_code, dto_data.name, 'site.addzero.biz.system.logger', dto_data.class_name,
    dto_data.kind, dto_data.visibility, NULL, 'EXPLICIT', '[]'::JSONB, dto_data.fields,
    ':lib:biz:system-logger', 1, 1, dto_data.description,
    TIMESTAMP '2026-08-20 21:35:00', TIMESTAMP '2026-08-20 21:35:00'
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
