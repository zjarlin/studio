-- 列表保留名称、标识和状态；详情表单继续编辑描述、备注与型号。
UPDATE lowcode_model
SET route_config = jsonb_set(
    route_config,
    '{listHiddenFields}',
    '["description", "remark", "model"]'::jsonb
)
WHERE model_code = 'iotProduct';
