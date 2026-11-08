-- 产品分类是目录筛选维度，不是产品的存在前提：允许产品先不分类。
UPDATE lowcode_model
SET route_config = JSONB_SET(route_config, '{formRequiredFields}', '["name"]'::JSONB, TRUE),
    update_time = TIMESTAMP '2026-11-08 10:00:00',
    version = version + 1
WHERE model_code = 'iotProduct'
  AND route_config IS NOT NULL;
