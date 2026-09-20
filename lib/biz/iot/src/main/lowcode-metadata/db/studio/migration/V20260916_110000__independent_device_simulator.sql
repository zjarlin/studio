-- 模拟器是独立协议设备，产品与设备仅提供联调入口。
INSERT INTO library_feature(id,library_id,feature_code,name,parent_id)
SELECT -202609161100001, library_id, 'simulation', '设备模拟器', parent_id
FROM library_feature WHERE feature_code='device'
ON CONFLICT (id) DO NOTHING;

INSERT INTO lowcode_model(id,create_time,update_time,feature_id,model_code,name,class_name,table_name,model_type,status,version,remark,entity_config,route_config)
VALUES (-202609161100002,now(),now(),-202609161100001,'iotSimulator','设备模拟器','IotSimulator','iot_simulator','ENTITY',1,1,
    '独立配置和运行协议服务器，支持真实客户端读写。',
    '{"sourceMode":"GENERATED","baseMode":"DEFAULT","baseModels":["BASE_ENTITY","DELETED"]}'::jsonb,
    '{"className":"IotSimulator","displayName":"设备模拟器","path":"/iot/simulator","enabledOperations":["CREATE","GET","PAGE","UPDATE","DELETE"],"formRequiredFields":["name"],"menu":{"enabled":true},"detailWorkspace":{"summary":[{"propertyPath":"name","label":"模拟器名称"},{"propertyPath":"description","label":"说明"}],"tabs":[{"tabCode":"server","label":"协议服务与调试","source":"CUSTOM_PANEL","componentKey":"iot.simulator.server"}]}}'::jsonb);
INSERT INTO lowcode_field(id,create_time,update_time,model_id,order_no,field_code,label,kotlin_type,db_column,required,list_visible,form_visible,form_control,serialized,max_length,natural_key,create_writable,update_writable)
VALUES (-202609161100003,now(),now(),-202609161100002,10,'name','模拟器名称','String','name',true,true,true,'INPUT',false,255,false,true,true),
       (-202609161100004,now(),now(),-202609161100002,20,'description','说明','String?','description',false,true,true,'TEXTAREA',false,2000,false,true,true);

UPDATE lowcode_model SET route_config=jsonb_set(route_config,'{detailWorkspace,tabs}',(
    SELECT jsonb_agg(CASE WHEN tab->>'tabCode'='simulation' THEN jsonb_set(tab,'{label}','"设备模拟器"'::jsonb) ELSE tab END ORDER BY ordinal)
    FROM jsonb_array_elements(route_config->'detailWorkspace'->'tabs') WITH ORDINALITY AS items(tab,ordinal)
)),version=version+1 WHERE model_code IN ('iotDevice','iotProduct');
