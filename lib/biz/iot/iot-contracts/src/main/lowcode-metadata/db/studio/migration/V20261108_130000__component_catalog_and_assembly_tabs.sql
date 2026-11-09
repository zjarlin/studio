-- 组件语义收敛：组件 = 一种协议 + 一个物模型（如 Modbus 电表、Modbus 三色灯），在组件库里维护；
-- 产品是机型，勾选「成套清单」；设备是实例，勾选「装配」并按组件绑定现场连接。
-- 两个页签共用同一个组件勾选面板（iot.assembly.components），只是文案不同。
UPDATE lowcode_model AS model
SET route_config = jsonb_set(model.route_config, '{detailWorkspace,tabs}', (
        SELECT jsonb_agg(
            CASE
                WHEN tab.value ->> 'tabCode' = 'components' AND model.model_code = 'iotProduct'
                    THEN tab.value || '{"label":"成套清单"}'::jsonb
                WHEN tab.value ->> 'tabCode' = 'components'
                    THEN tab.value || '{"label":"装配"}'::jsonb
                ELSE tab.value
            END
            ORDER BY tab.position)
        FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}')
            WITH ORDINALITY AS tab(value, position)
    )),
    update_time = TIMESTAMP '2026-11-08 13:00:00',
    version = version + 1
WHERE model.model_code IN ('iotProduct', 'iotDevice')
  AND model.route_config #> '{detailWorkspace,tabs}' @> '[{"tabCode":"components"}]'::jsonb;
