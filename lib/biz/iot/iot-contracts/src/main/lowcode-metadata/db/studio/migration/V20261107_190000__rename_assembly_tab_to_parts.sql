-- 组件只在「由多个可独立寻址的部件组成」时才有意义：单体资产的本体就是它自己。
-- 页签保留（tabCode 不变，面板注册不变），只把文案从「装配」改为「部件」，
-- 避免把本体协议误当成必须装配出来的东西。
UPDATE lowcode_model AS model
SET route_config = jsonb_set(model.route_config, '{detailWorkspace,tabs}', (
        SELECT jsonb_agg(
            CASE WHEN tab.value ->> 'tabCode' = 'components'
                 THEN tab.value || '{"label":"部件"}'::jsonb
                 ELSE tab.value END
            ORDER BY tab.position)
        FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}')
            WITH ORDINALITY AS tab(value, position)
    )),
    update_time = TIMESTAMP '2026-11-07 19:00:00',
    version = version + 1
WHERE model.model_code IN ('iotProduct', 'iotDevice')
  AND model.route_config #> '{detailWorkspace,tabs}' @> '[{"tabCode":"components"}]'::jsonb;
