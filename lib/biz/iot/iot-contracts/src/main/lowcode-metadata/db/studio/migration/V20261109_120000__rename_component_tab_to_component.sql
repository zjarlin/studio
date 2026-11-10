-- 部件改称组件：组件是可复用的「一种协议 + 一个物模型」，不绑定某个产品。
-- 页签 tabCode 与面板注册保持不变，只把产品/设备详情页的文案统一为「组件」。
UPDATE lowcode_model AS model
SET route_config = jsonb_set(model.route_config, '{detailWorkspace,tabs}', (
        SELECT jsonb_agg(
            CASE WHEN tab.value ->> 'tabCode' = 'components'
                 THEN tab.value || '{"label":"组件"}'::jsonb
                 ELSE tab.value END
            ORDER BY tab.position)
        FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}')
            WITH ORDINALITY AS tab(value, position)
    )),
    update_time = TIMESTAMP '2026-11-09 12:00:00',
    version = version + 1
WHERE model.model_code IN ('iotProduct', 'iotDevice')
  AND model.route_config #> '{detailWorkspace,tabs}' @> '[{"tabCode":"components"}]'::jsonb;
