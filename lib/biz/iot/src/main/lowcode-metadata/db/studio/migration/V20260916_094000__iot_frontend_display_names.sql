-- 展示文案独立配置，模型编码、实体名称和接口路径保持原有身份。
UPDATE lowcode_model
SET route_config=jsonb_set(route_config,'{displayName}',to_jsonb(regexp_replace(name,'^IoT[[:space:]]*','','i'))),
    version=version+1
WHERE model_code LIKE 'iot%' AND route_config IS NOT NULL AND name ~* '^IoT[[:space:]]';
