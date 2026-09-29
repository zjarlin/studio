-- 产品和设备统一在聚合工作台直接编辑，首图优先，详细资料折叠。
UPDATE lowcode_model
SET route_config = jsonb_set(route_config, '{detailWorkspace}',
        route_config->'detailWorkspace' || '{"imageProperty":"image","imagePosition":"LEFT","summaryColumns":3}'::jsonb),
    version = version + 1
WHERE model_code IN ('iotProduct', 'iotDevice');
