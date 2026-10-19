-- 资产所属项目由右上角全局项目上下文唯一决定，表单不再暴露项目选择，避免出现与上下文冲突的第二真相来源。
UPDATE lowcode_relation
SET form_visible = false,
    create_writable = false,
    update_writable = false,
    update_time = TIMESTAMP '2026-10-14 10:00:00'
WHERE model_id IN (SELECT id FROM lowcode_model WHERE model_code IN ('iotDevice', 'iotProduct'))
  AND relation_code = 'project';

-- 设备表单原本把项目列为必填字段，去掉必填项，只保留业务必填。
UPDATE lowcode_model
SET route_config = JSONB_SET(
        route_config,
        '{formRequiredFields}',
        '["name","deviceKey"]'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-10-14 10:00:00',
    version = version + 1
WHERE model_code = 'iotDevice'
  AND route_config IS NOT NULL;

UPDATE lowcode_model
SET update_time = TIMESTAMP '2026-10-14 10:00:00',
    version = version + 1
WHERE model_code = 'iotProduct';
