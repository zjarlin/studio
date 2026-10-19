-- 历史表复用实时采集的模型标题、质量与本地时间呈现，仍从原服务端分页接口读取。
UPDATE lowcode_model AS model
SET route_config = jsonb_set(model.route_config, '{detailWorkspace,tabs}', (
    SELECT jsonb_agg(
        CASE WHEN tab ->> 'tabCode' = 'history'
            THEN (tab - 'columns') || '{"source":"CUSTOM_PANEL","componentKey":"iot.assembly.history"}'::jsonb
            ELSE tab
        END ORDER BY position
    )
    FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}')
        WITH ORDINALITY AS entry(tab, position)
)), version = version + 1
WHERE model.model_code = 'iotDevice'
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}') AS tab
    WHERE tab ->> 'tabCode' = 'history' AND tab ->> 'source' = 'REST_PAGE'
  );
