-- 字段可空性由 required 表达，kotlin_type 保存基础类型。
UPDATE lowcode_field SET kotlin_type='String' WHERE model_id=(SELECT id FROM lowcode_model WHERE model_code='iotSimulator') AND field_code='description';
UPDATE lowcode_model SET version=version+1 WHERE model_code='iotSimulator';
