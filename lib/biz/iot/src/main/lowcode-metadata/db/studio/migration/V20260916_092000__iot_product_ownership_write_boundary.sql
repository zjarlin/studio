-- 产品归属只由装配事务维护，生成 CRUD 通过视图读取，不再写入视图关系。
UPDATE lowcode_relation SET form_visible=false,create_writable=false,update_writable=false
WHERE (model_id=(SELECT id FROM lowcode_model WHERE model_code='iotDevice') AND relation_code='product')
   OR (model_id=(SELECT id FROM lowcode_model WHERE model_code='iotProduct') AND relation_code='devices');
UPDATE lowcode_model SET version=version+1 WHERE model_code IN('iotProduct','iotDevice');
