-- 产品没有实时采集视区，折叠首图(避免空图占据视区)的理由只对设备成立。
-- 恢复产品首图 image 到基本资料左上(与仓库 R__ 运行时契约 image+LEFT 一致)，图标 icon 仍留在更多信息。
UPDATE lowcode_model
SET route_config = jsonb_set(
        route_config,
        '{detailWorkspace}',
        (route_config->'detailWorkspace')
            || '{"imageProperty":"image","imagePosition":"LEFT","summaryColumns":3}'::jsonb
    ),
    version = version + 1
WHERE model_code = 'iotProduct'
  AND route_config->'detailWorkspace'->>'imageProperty' IS NULL
  AND (route_config->'detailWorkspace'->>'summaryColumns')::int > 3;
