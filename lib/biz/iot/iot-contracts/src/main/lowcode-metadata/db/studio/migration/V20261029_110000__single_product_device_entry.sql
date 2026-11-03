-- 产品与设备合并为一页「左产品、右设备」后，导航只保留一个入口。
-- 产品仍是设备模型的实体之一（设备页签需要产品列表接口），因此不删除模型，
-- 只关掉产品自身的菜单项；设备菜单更名为「产品与设备」并沿用其组件路径。
UPDATE lowcode_model
SET route_config = JSONB_SET(route_config, '{menu,enabled}', 'false'::JSONB, TRUE),
    update_time = TIMESTAMP '2026-10-29 11:00:00',
    version = version + 1
WHERE model_code = 'iotProduct'
  AND route_config IS NOT NULL;

UPDATE lowcode_model
SET route_config = JSONB_SET(
        JSONB_SET(route_config, '{displayName}', '"产品与设备"'::JSONB, TRUE),
        '{menu,sort}', '1'::JSONB, TRUE
    ),
    update_time = TIMESTAMP '2026-10-29 11:00:00',
    version = version + 1
WHERE model_code = 'iotDevice'
  AND route_config IS NOT NULL;
