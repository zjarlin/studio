UPDATE lowcode_model model
SET route_config = jsonb_set(
        COALESCE(model.route_config, '{}'::JSONB),
        '{excel,exportColumns}',
        export_metadata.columns,
        true
    ),
    update_time = TIMESTAMP '2026-08-20 14:02:00'
FROM (
    VALUES
        (
            'systemRole',
            $json$[
              {"name":"code","type":"string","format":null,"required":false,"arrayItemType":null,"description":"编码。","dictionaryCode":null},
              {"name":"sort","type":"integer","format":"int32","required":false,"arrayItemType":null,"description":"顺序。","dictionaryCode":null},
              {"name":"name","type":"string","format":null,"required":false,"arrayItemType":null,"description":"名称。","dictionaryCode":null},
              {"name":"status","type":"string","format":null,"required":false,"arrayItemType":null,"description":"状态（0: 关闭, 1: 开启）。","dictionaryCode":null},
              {"name":"type","type":"integer","format":"int32","required":false,"arrayItemType":null,"description":"角色类型。","dictionaryCode":null},
              {"name":"dataScope","type":"integer","format":"int32","required":false,"arrayItemType":null,"description":"数据范围。","dictionaryCode":null}
            ]$json$::JSONB
        ),
        (
            'systemUser',
            $json$[
              {"name":"username","type":"string","format":null,"required":false,"arrayItemType":null,"description":"账号。","dictionaryCode":null},
              {"name":"realname","type":"string","format":null,"required":false,"arrayItemType":null,"description":"姓名。","dictionaryCode":null},
              {"name":"mobile","type":"string","format":null,"required":false,"arrayItemType":null,"description":"联系方式。","dictionaryCode":null},
              {"name":"sex","type":"string","format":null,"required":false,"arrayItemType":null,"description":"性别。","dictionaryCode":null},
              {"name":"idCard","type":"string","format":null,"required":false,"arrayItemType":null,"description":"身份证号。","dictionaryCode":null},
              {"name":"workNo","type":"string","format":null,"required":false,"arrayItemType":null,"description":"工号。","dictionaryCode":null},
              {"name":"entryDate","type":"string","format":"date","required":false,"arrayItemType":null,"description":"入职日期。","dictionaryCode":null},
              {"name":"nation","type":"string","format":null,"required":false,"arrayItemType":null,"description":"民族。","dictionaryCode":null},
              {"name":"nativePlace","type":"string","format":null,"required":false,"arrayItemType":null,"description":"籍贯。","dictionaryCode":null},
              {"name":"address","type":"string","format":null,"required":false,"arrayItemType":null,"description":"现住址。","dictionaryCode":null},
              {"name":"status","type":"string","format":null,"required":false,"arrayItemType":null,"description":"用户状态。","dictionaryCode":null},
              {"name":"departmentNames","type":"string","format":null,"required":false,"arrayItemType":null,"description":"所属部门。","dictionaryCode":null},
              {"name":"roleNames","type":"string","format":null,"required":false,"arrayItemType":null,"description":"人员角色。","dictionaryCode":null},
              {"name":"createTime","type":"string","format":"date-time","required":false,"arrayItemType":null,"description":"创建时间。","dictionaryCode":null},
              {"name":"remark","type":"string","format":null,"required":false,"arrayItemType":null,"description":"备注。","dictionaryCode":null}
            ]$json$::JSONB
        )
) AS export_metadata(model_code, columns)
WHERE model.model_code = export_metadata.model_code;
