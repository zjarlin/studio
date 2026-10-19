-- 侧边栏菜单顺序：产品排在设备前面，设备模拟器从导航隐藏。
-- 产品/设备显式声明 sort；模拟器关闭 menu.enabled，生成器会将其停用并隐藏。
UPDATE lowcode_model
SET route_config = jsonb_set(route_config, '{menu,sort}', '1'::jsonb, TRUE),
    update_time = TIMESTAMP '2026-10-05 09:00:00',
    version = version + 1
WHERE model_code = 'iotProduct';

UPDATE lowcode_model
SET route_config = jsonb_set(route_config, '{menu,sort}', '2'::jsonb, TRUE),
    update_time = TIMESTAMP '2026-10-05 09:00:00',
    version = version + 1
WHERE model_code = 'iotDevice';

UPDATE lowcode_model
SET route_config = jsonb_set(route_config, '{menu,enabled}', 'false'::jsonb, TRUE),
    update_time = TIMESTAMP '2026-10-05 09:00:00',
    version = version + 1
WHERE model_code = 'iotSimulator';
