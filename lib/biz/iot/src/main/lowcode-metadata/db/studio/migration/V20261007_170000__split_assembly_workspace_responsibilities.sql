-- 模型定义、组件实例、通信连接、属性地址、动作执行和事件触发分别维护。
UPDATE lowcode_model AS model
SET route_config = jsonb_set(model.route_config, '{detailWorkspace,tabs}', (
    SELECT jsonb_agg(expanded.tab ORDER BY original.position, expanded.position)
    FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}')
        WITH ORDINALITY AS original(tab, position)
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE original.tab ->> 'tabCode'
            WHEN 'models' THEN jsonb_build_array(
                original.tab || '{"label":"模型"}'::jsonb,
                '{"tabCode":"components","label":"装配","source":"CUSTOM_PANEL","componentKey":"iot.assembly.components"}'::jsonb
            )
            WHEN 'connections' THEN jsonb_build_array(
                original.tab || '{"label":"连接"}'::jsonb,
                '{"tabCode":"points","label":"点位","source":"CUSTOM_PANEL","componentKey":"iot.assembly.points"}'::jsonb
            )
            WHEN 'behaviors' THEN '[
                {"tabCode":"actions","label":"动作","source":"CUSTOM_PANEL","componentKey":"iot.assembly.actions"},
                {"tabCode":"events","label":"事件","source":"CUSTOM_PANEL","componentKey":"iot.assembly.events"}
            ]'::jsonb
            WHEN 'observations' THEN jsonb_build_array(original.tab || '{"label":"实时数据"}'::jsonb)
            ELSE jsonb_build_array(original.tab)
        END
    ) WITH ORDINALITY AS expanded(tab, position)
)), version = version + 1
WHERE model.model_code IN ('iotProduct', 'iotDevice');
