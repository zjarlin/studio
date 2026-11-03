-- BaseNode 不声明业务树关系；旧 parent/children 关系由产品分类自身继续声明。
UPDATE lowcode_model
SET entity_config = COALESCE(entity_config, '{}'::JSONB) - 'inheritedRelationCodes',
    update_time = TIMESTAMP '2026-08-24 17:13:00',
    version = version + 1
WHERE model_code IN ('iotDevice', 'iotProduct', 'iotDeviceCategory', 'iotProductCategory');
