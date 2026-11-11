-- 连接与点位按实例合并为接入：同一实例的连接和点位在同一处维护，组件再多也不新增页签。
-- 设备详情工作台原来的 connections（连接）与 points（点位）两个页签合并成一个 access（接入）
-- 页签，位置沿用 connections 原来的位置（即 components 之后、actions 之前；只有一个存在时用它自己的位置）。
-- 只改设备（iotDevice）；产品页只有 models/components，不在此改动。
-- 幂等：已有 access 页签时不再插入；连接与点位都不存在时也不动；其余页签字段原样保留。
UPDATE lowcode_model AS model
SET route_config = jsonb_set(model.route_config, '{detailWorkspace,tabs}', (
    SELECT jsonb_agg(expanded.tab ORDER BY original.position, expanded.position)
    FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}')
        WITH ORDINALITY AS original(tab, position)
    CROSS JOIN LATERAL (
        SELECT min(anchor.position) AS position
        FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}')
            WITH ORDINALITY AS anchor(tab, position)
        WHERE anchor.tab ->> 'tabCode' IN ('connections', 'points')
    ) AS accessAnchor
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE
            WHEN original.tab ->> 'tabCode' IN ('connections', 'points') THEN
                CASE WHEN original.position = accessAnchor.position THEN jsonb_build_array(
                    '{"tabCode":"access","label":"接入","source":"CUSTOM_PANEL","componentKey":"iot.assembly.access"}'::jsonb
                ) ELSE '[]'::jsonb END
            ELSE jsonb_build_array(original.tab)
        END
    ) WITH ORDINALITY AS expanded(tab, position)
)),
    update_time = TIMESTAMP '2026-11-11 14:00:00',
    version = version + 1
WHERE model.model_code = 'iotDevice'
  AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}') AS existing
      WHERE existing ->> 'tabCode' = 'access'
  )
  AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}') AS merged
      WHERE merged ->> 'tabCode' IN ('connections', 'points')
  );
