UPDATE lowcode_model model
SET route_config = jsonb_set(
        COALESCE(model.route_config, '{}'::JSONB),
        '{excel,exportColumns}',
        $json$[
          {"name":"code","type":"string","format":null,"required":false,"arrayItemType":null,"description":"编码。","dictionaryCode":null},
          {"name":"name","type":"string","format":null,"required":false,"arrayItemType":null,"description":"名称。","dictionaryCode":null},
          {"name":"sort","type":"integer","format":"int32","required":false,"arrayItemType":null,"description":"顺序。","dictionaryCode":null},
          {"name":"status","type":"string","format":null,"required":false,"arrayItemType":null,"description":"状态（0: 关闭, 1: 开启）。","dictionaryCode":null}
        ]$json$::JSONB,
        true
    ),
    update_time = TIMESTAMP '2026-08-20 14:01:00'
WHERE model.model_code = 'post';
