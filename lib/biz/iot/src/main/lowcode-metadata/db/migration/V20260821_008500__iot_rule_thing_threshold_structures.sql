WITH dto_data(id, dto_code, name, package_name, class_name, visibility, fields, annotations, super_types, description) AS (
    VALUES
      (-202608210085001, 'iotRuleCondition', 'IoT 规则条件', 'site.addzero.biz.iot.rule', 'IotRuleCondition', 'PUBLIC',
       $json$[
         {"name":"subject","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"subject"}]}]},
         {"name":"field","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"field"}]}]},
         {"name":"operator","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.iot.rule.IotRuleOperator","arguments":[],"nullable":false},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"operator"}]}]},
         {"name":"value","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Any","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"value"}]}]},
         {"name":"values","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.Any","arguments":[],"nullable":true}],"nullable":false},"defaultValue":{"kind":"EMPTY_LIST"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"values"}]}]}
       ]$json$::jsonb,
       $json$[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonCreator","arguments":[]}]$json$::jsonb,
       $json$[{"qualifiedName":"site.addzero.biz.iot.rule.IotRuleExpression","arguments":[],"nullable":false}]$json$::jsonb,
       'IoT 规则中的单个字段条件。'),
      (-202608210085002, 'iotRuleGroup', 'IoT 规则表达式组', 'site.addzero.biz.iot.rule', 'IotRuleGroup', 'PUBLIC',
       $json$[
         {"name":"operator","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.iot.rule.IotRuleGroupOperator","arguments":[],"nullable":false},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"operator"}]}]},
         {"name":"children","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.rule.IotRuleExpression","arguments":[],"nullable":false}],"nullable":false},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"children"}]}]},
         {"name":"threshold","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"threshold"}]}]},
         {"name":"min","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"min"}]}]},
         {"name":"max","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"max"}]}]}
       ]$json$::jsonb,
       $json$[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonCreator","arguments":[]}]$json$::jsonb,
       $json$[{"qualifiedName":"site.addzero.biz.iot.rule.IotRuleExpression","arguments":[],"nullable":false}]$json$::jsonb,
       'IoT 规则中的组合表达式。'),
      (-202608210085003, 'iotSceneRuleTrigger', '场景联动触发器', 'site.addzero.biz.iot.rule', 'IotSceneRuleTrigger', 'PUBLIC',
       $json$[
         {"name":"type","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"productId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"deviceId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"identifier","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"operator","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"value","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"cronExpression","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"conditionGroups","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.rule.generated.dto.IotSceneRuleCondition","arguments":[],"nullable":false}],"nullable":false}],"nullable":false},"defaultValue":{"kind":"EMPTY_LIST"}}
       ]$json$::jsonb, '[]'::jsonb, '[]'::jsonb, '场景联动触发器配置。'),
      (-202608210085004, 'iotSceneRuleCondition', '场景联动条件', 'site.addzero.biz.iot.rule', 'IotSceneRuleCondition', 'PUBLIC',
       $json$[
         {"name":"type","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"productId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"deviceId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"identifier","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"operator","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
         {"name":"param","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}}
       ]$json$::jsonb, '[]'::jsonb, '[]'::jsonb, '场景联动附加条件。'),
      (-202608210085005, 'iotSceneRuleAction', '场景联动动作', 'site.addzero.biz.iot.rule', 'IotSceneRuleAction', 'PUBLIC',
       $json$[
         {"name":"type","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"productId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"deviceId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"identifier","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"params","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}},
         {"name":"alertConfigId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"}}
       ]$json$::jsonb, '[]'::jsonb, '[]'::jsonb, '场景联动执行动作。'),
      (-202608210085006, 'iotThingServiceSpec', '物模型服务配置', 'site.addzero.biz.iot.thing', 'IotThingServiceSpec', 'PUBLIC',
       $json$[{"name":"value","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"value"}]}]}]$json$::jsonb,
       $json$[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonCreator","arguments":[]}]$json$::jsonb, '[]'::jsonb, 'IoT 物模型服务配置。'),
      (-202608210085007, 'iotThingProtocolSpec', '物模型协议配置', 'site.addzero.biz.iot.thing', 'IotThingProtocolSpec', 'PUBLIC',
       $json$[
         {"name":"modbus","nullability":"NULLABLE","kotlinType":{"qualifiedName":"site.addzero.biz.iot.thing.generated.dto.ModbusProtocolConfig","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"modbus"}]}]},
         {"name":"s7","nullability":"NULLABLE","kotlinType":{"qualifiedName":"site.addzero.biz.iot.thing.generated.dto.S7ProtocolConfig","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"s7"}]}]}
       ]$json$::jsonb,
       $json$[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonCreator","arguments":[]}]$json$::jsonb, '[]'::jsonb, 'IoT 物模型协议配置。'),
      (-202608210085008, 'modbusProtocolConfig', 'Modbus 寄存器配置', 'site.addzero.biz.iot.thing', 'ModbusProtocolConfig', 'PUBLIC',
       $json$[{"name":"offset","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"offset"}]}]}]$json$::jsonb,
       $json$[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonCreator","arguments":[]}]$json$::jsonb, '[]'::jsonb, 'Modbus 寄存器配置。'),
      (-202608210085009, 's7ProtocolConfig', 'S7 数据区配置', 'site.addzero.biz.iot.thing', 'S7ProtocolConfig', 'PUBLIC',
       $json$[
         {"name":"area","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"area"}]}]},
         {"name":"areaNumber","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"areaNumber"}]}]},
         {"name":"byteOffset","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"byteOffset"}]}]},
         {"name":"bitOffset","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true},"defaultValue":{"kind":"NULL"},"annotations":[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonProperty","useSiteTarget":"PARAM","arguments":[{"kind":"STRING","value":"bitOffset"}]}]}
       ]$json$::jsonb,
       $json$[{"qualifiedName":"com.fasterxml.jackson.annotation.JsonCreator","arguments":[]}]$json$::jsonb, '[]'::jsonb, 'S7 数据区配置。'),
      (-202608210085010, 'iotThresholdCalculation', '同比环比阈值', 'site.addzero.biz.iot.threshold', 'IotThresholdCalculation', 'PUBLIC',
       $json$[
         {"name":"mom","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"momElectric","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"momWater","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"momBalance","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"yoy","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"yoyElectric","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"yoyWater","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"yoyBalance","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}}
       ]$json$::jsonb, '[]'::jsonb, '[]'::jsonb, '同比和环比阈值配置。')
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, annotations, super_types, target_module,
    status, version, description, create_time, update_time
)
SELECT dto_data.id, dto_data.dto_code, dto_data.name, dto_data.package_name, dto_data.class_name,
       'STRUCTURE', dto_data.visibility, NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
       dto_data.annotations, dto_data.super_types, ':lib:biz:iot', 1, 1, dto_data.description,
       TIMESTAMP '2026-08-21 03:40:00', TIMESTAMP '2026-08-21 03:40:00'
FROM dto_data
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind, visibility = EXCLUDED.visibility, source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode, excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields, annotations = EXCLUDED.annotations, super_types = EXCLUDED.super_types,
    target_module = EXCLUDED.target_module, status = EXCLUDED.status, version = EXCLUDED.version,
    description = EXCLUDED.description, update_time = EXCLUDED.update_time;

UPDATE lowcode_field field
SET kotlin_type = CASE
        WHEN model.model_code = 'iotSceneRule' AND field.field_code = 'triggers'
            THEN 'List<site.addzero.biz.iot.rule.generated.dto.IotSceneRuleTrigger>'
        WHEN model.model_code = 'iotSceneRule' AND field.field_code = 'actions'
            THEN 'List<site.addzero.biz.iot.rule.generated.dto.IotSceneRuleAction>'
        WHEN model.model_code = 'iotThingModel' AND field.field_code = 'protocolSpec'
            THEN 'site.addzero.biz.iot.thing.generated.dto.IotThingProtocolSpec'
        WHEN model.model_code = 'iotThingModel' AND field.field_code = 'serviceSpec'
            THEN 'site.addzero.biz.iot.thing.generated.dto.IotThingServiceSpec'
        WHEN model.model_code = 'iotThresholdConfig' AND field.field_code = 'cacle'
            THEN 'site.addzero.biz.iot.threshold.generated.dto.IotThresholdCalculation'
        ELSE field.kotlin_type
    END,
    update_time = TIMESTAMP '2026-08-21 03:40:00'
FROM lowcode_model model
WHERE model.id = field.model_id
  AND ((model.model_code = 'iotSceneRule' AND field.field_code IN ('triggers', 'actions'))
    OR (model.model_code = 'iotThingModel' AND field.field_code IN ('protocolSpec', 'serviceSpec'))
    OR (model.model_code = 'iotThresholdConfig' AND field.field_code = 'cacle'));

WITH additions(package_name, dto_codes) AS (
    VALUES
      ('site.addzero.biz.iot.rule', ARRAY['iotRuleCondition', 'iotRuleGroup', 'iotSceneRuleTrigger', 'iotSceneRuleCondition', 'iotSceneRuleAction']),
      ('site.addzero.biz.iot.thing', ARRAY['iotThingServiceSpec', 'iotThingProtocolSpec', 'modbusProtocolConfig', 's7ProtocolConfig']),
      ('site.addzero.biz.iot.threshold', ARRAY['iotThresholdCalculation'])
), updated AS (
    SELECT application.application_id,
        jsonb_agg(
            CASE WHEN additions.package_name IS NULL THEN feature.value ELSE feature.value || jsonb_build_object(
                'dtoCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                    SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                    UNION SELECT unnest(additions.dto_codes)
                ) codes), '[]'::jsonb)
            ) END ORDER BY feature.ordinality
        ) AS features
    FROM application_definition application
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::jsonb))
        WITH ORDINALITY AS feature(value, ordinality)
    LEFT JOIN additions ON additions.package_name = feature.value ->> 'packageName'
        AND feature.value ->> 'targetModule' = ':lib:biz:iot'
    GROUP BY application.application_id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', updated.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 03:40:00'
FROM updated
WHERE updated.application_id = application.application_id;
