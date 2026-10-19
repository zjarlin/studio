-- 协议接入工作台维护连接与物模型映射，恢复其写入契约；协议和物模型目录保持只读。
UPDATE lowcode_model
SET route_config = jsonb_set(route_config, '{enabledOperations}',
    '["CREATE","DELETE","GET","LIST_BY_CONDITION","PAGE","SIMPLE_LIST","UPDATE","UPSERT"]'::jsonb),
    version = version + 1
WHERE model_code IN ('iotDriverBinding', 'iotThingBinding');
