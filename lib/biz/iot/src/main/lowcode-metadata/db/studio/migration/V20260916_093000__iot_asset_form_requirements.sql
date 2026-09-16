-- 设备可以先建档，产品归属随后在装配页配置；项目不是通用设备建档的必填条件。
UPDATE lowcode_model SET route_config=jsonb_set(route_config,'{formRequiredFields}','["name","deviceKey"]'::jsonb),version=version+1
WHERE model_code='iotDevice';
