-- 画面、变量和函数属于既有业务项目；配置修订与引用校验由聚合事务负责。
INSERT INTO library_feature(id,library_id,feature_code,name,parent_id)
SELECT -202610112300001,library_id,'scada','组态资产',parent_id
FROM library_feature WHERE feature_code='device'
ON CONFLICT (id) DO NOTHING;

INSERT INTO lowcode_model(id,create_time,update_time,feature_id,model_code,name,class_name,table_name,model_type,status,version,remark,entity_config,route_config)
VALUES (-202610112300002,now(),now(),-202610112300001,'iotScadaAsset','组态资产','IotScadaAsset','iot_scada_asset','ENTITY',1,1,
    '项目内具有稳定图身份和配置修订的画面、变量与函数。保存通过组态聚合端点执行。',
    '{"sourceMode":"GENERATED","baseMode":"INHERITED","baseModels":["SNOWFLAKE_ID","CREATE_TIME","UPDATE_TIME","TENANT","DELETED"]}'::jsonb,
    '{"className":"IotScadaAsset","displayName":"组态资产","path":"/iot/scada-asset","enabledOperations":[],"menu":{"enabled":false}}'::jsonb);

INSERT INTO lowcode_field(id,create_time,update_time,model_id,order_no,field_code,label,kotlin_type,db_column,required,list_visible,form_visible,form_control,serialized,max_length,natural_key,create_writable,update_writable)
VALUES
    (-202610112300003,now(),now(),-202610112300002,10,'name','名称','String','name',true,true,true,'INPUT',false,80,false,false,false),
    (-202610112300004,now(),now(),-202610112300002,20,'code','标识','String','code',true,true,true,'INPUT',false,80,false,false,false),
    (-202610112300005,now(),now(),-202610112300002,30,'kind','资产类型','String','kind',true,true,true,'INPUT',false,20,false,false,false),
    (-202610112300006,now(),now(),-202610112300002,40,'revision','配置修订','Long','revision',true,true,false,'INPUT',false,NULL,false,false,false),
    (-202610112300007,now(),now(),-202610112300002,50,'content','资产内容','Map<String, Any?>','content',true,false,false,'TEXTAREA',true,NULL,false,false,false);

INSERT INTO lowcode_relation(id,model_id,order_no,relation_code,label,relation_type,target_model_id,join_column,required,list_visible,form_visible,create_writable,update_writable)
VALUES (-202610112300008,-202610112300002,60,'project','项目','MANY_TO_ONE',-5015,'project_id',true,true,false,false,false);
