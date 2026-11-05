-- 产品只维护模型与组件模板；真实连接、数据和控制归设备工作台。
UPDATE ${studioSchema}.lowcode_model AS model
SET route_config = jsonb_set(model.route_config, '{detailWorkspace,tabs}', (
    SELECT jsonb_agg(tab ORDER BY position)
    FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}')
        WITH ORDINALITY AS original(tab, position)
    WHERE tab ->> 'tabCode' IN ('models', 'components')
)), version = version + 1
WHERE model.model_code = 'iotProduct'
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(model.route_config #> '{detailWorkspace,tabs}') AS tab
    WHERE tab ->> 'tabCode' NOT IN ('models', 'components')
  );
