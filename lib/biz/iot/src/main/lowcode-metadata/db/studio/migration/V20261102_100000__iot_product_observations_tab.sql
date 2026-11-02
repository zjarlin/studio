-- 产品级「试读」原本只在列表行的右键/「⋯」菜单里，「编辑」工作台没有对应页签。
-- 行内入口收敛成「编辑」「删除」之后，实时数据必须回到编辑工作台，否则产品侧没有
-- 唯一可见入口。这里给 iotProduct 的 detailWorkspace 补「实时数据」页签（放在最前，
-- 与 iotDevice 一致），幂等：已有该页签只纠正标签与组件键，不重复追加。
UPDATE ${studioSchema}.lowcode_model AS model
SET route_config = jsonb_set(model.route_config, '{detailWorkspace,tabs}', (
    SELECT jsonb_agg(ordered.tab ORDER BY ordered.position)
    FROM (
        SELECT
            CASE WHEN tab ->> 'tabCode' = 'observations'
                THEN tab || '{"label":"实时数据","source":"CUSTOM_PANEL","componentKey":"iot.assembly.observations"}'::jsonb
                ELSE tab
            END AS tab,
            CASE WHEN tab ->> 'tabCode' = 'observations' THEN 0 ELSE position END AS position
        FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}')
            WITH ORDINALITY AS original(tab, position)
        UNION ALL
        SELECT '{"tabCode":"observations","label":"实时数据","source":"CUSTOM_PANEL","componentKey":"iot.assembly.observations"}'::jsonb, 0
        WHERE NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}') AS existing
            WHERE existing ->> 'tabCode' = 'observations'
        )
    ) AS ordered
)), version = version + 1
WHERE model.model_code = 'iotProduct'
  AND model.route_config #> '{detailWorkspace,tabs}' IS NOT NULL;
