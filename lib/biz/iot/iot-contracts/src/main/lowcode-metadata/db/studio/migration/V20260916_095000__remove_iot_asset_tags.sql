-- 标签退出领域模型，产品与设备不再声明标签关联或继承结果。
DELETE FROM lowcode_relation
WHERE target_model_id IN (SELECT id FROM lowcode_model WHERE model_code = 'iotTag');

UPDATE lowcode_model model
SET entity_config = jsonb_set(entity_config, '{formulaProperties}', COALESCE((
        SELECT jsonb_agg(property ORDER BY position)
        FROM jsonb_array_elements(entity_config -> 'formulaProperties') WITH ORDINALITY AS items(property, position)
        WHERE property ->> 'propertyCode' <> 'allTags'
    ), '[]'::jsonb)),
    version = version + 1
WHERE model_code = 'iotDevice';

UPDATE lowcode_model model
SET route_config = jsonb_set(route_config, '{fetchPaths}', COALESCE((
        SELECT jsonb_agg(path ORDER BY position)
        FROM jsonb_array_elements_text(route_config -> 'fetchPaths') WITH ORDINALITY AS paths(path, position)
        WHERE path !~ '^(allTags|tags|product\.tags)(\.|$)'
    ), '[]'::jsonb)),
    version = version + 1
WHERE model_code IN ('iotDevice', 'iotProduct');

DELETE FROM lowcode_model WHERE model_code = 'iotTag';

UPDATE library_feature
SET description = '可被多个产品和设备复用的属性、服务、事件物模型。'
WHERE feature_code = 'thing'
  AND library_id = (SELECT id FROM lowcode_definition WHERE code = 'iot');
