-- 名称由协议能力目录派生；业务用途放在说明中。
UPDATE lowcode_field SET form_visible=false
WHERE model_id=(SELECT id FROM lowcode_model WHERE model_code='iotSimulator') AND field_code='name';
UPDATE lowcode_model SET route_config=jsonb_set(route_config,'{formRequiredFields}','[]'::jsonb),version=version+1
WHERE model_code='iotSimulator';
