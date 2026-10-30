-- IoT 导航入口的唯一事实源（studio/lib/biz/iot）。
--
-- 背景：产品/设备/告警/规则等 IoT 菜单只由 system/user 的
-- V20260702_170200__system_menu_initial_data.sql 种下，写的是旧前端路径
-- （iot/product/product/index、iot/device/device/index、iot/rule/data/index、
-- iot/product/category/index、iot/thingmodel/index 等）。
-- iot-platform 后来用一串应用级迁移把这些入口收敛成「产品与设备」单入口；
-- water-treatment 这类新应用没有那些迁移，于是拿到 11 条死菜单
-- （studio/packages/iot 里没有对应页面）。
--
-- 现在把收敛规则下沉到 IoT 业务库本身：任何依赖 //studio/lib/biz/iot 的应用
-- 都自动得到同一份 IoT 导航，不再由各应用重复维护第二份菜单迁移。
--
-- 约定：
--   * 只做幂等收敛，不对空库造菜单（没有种子就不新增，避免凭空出现空壳入口）；
--   * 旧路径改写成 studio/packages/iot 实际提供的组件路径；
--   * 产品独立入口停用隐藏，保留数据可回滚（产品与设备一处入口）。

-- 1) 旧的「设备」入口 → 产品与设备（同一张生成页：左产品、右设备）
UPDATE "system_menu"
SET "component" = 'generated/IotDevice/index',
    "component_name" = 'IotDeviceGenerated',
    "name" = '产品与设备',
    "path" = 'iot/device',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2
  AND "component" IN (
      'iot/device/device/index',
      'Equipment/equipmentPlus/index'
  );

-- 1b) 旧的「产品」入口停用隐藏：产品模型与接口仍保留，只是不再单独占一个菜单。
--     先停用再改写，避免两条旧入口都变成 visible 的「产品与设备」而重复。
UPDATE "system_menu"
SET "component" = 'generated/IotProduct/index',
    "component_name" = 'IotProductGenerated',
    "path" = 'iot/product',
    "status" = 0,
    "visible" = FALSE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2
  AND "component" IN (
      'iot/product/product/index',
      'Equipment/product/listIndex'
  );

-- 2) 产品分类 / 设备分组 → 对应的生成页
UPDATE "system_menu"
SET "component" = 'generated/IotProductCategory/index',
    "component_name" = 'IotProductCategoryGenerated',
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2 AND "component" = 'iot/product/category/index';

UPDATE "system_menu"
SET "component" = 'generated/IotDeviceCategory/index',
    "component_name" = 'IotDeviceCategoryGenerated',
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2 AND "component" = 'iot/device/group/index';

-- 3) 场景联动 / 数据流转旧路径 → studio/packages/iot 提供的实际页面
--    场景联动与规则引擎是同一个页面（iot-platform 里 /iot/rule/scene 就重定向到规则引擎）。
UPDATE "system_menu"
SET "component" = 'iot/rule/engine/index',
    "component_name" = 'IoTRuleEngine',
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2 AND "component" = 'iot/rule/scene/index';

-- 3) 数据流转旧路径 → 规则引擎数据桥（studio/packages/iot 提供的实际页面）
UPDATE "system_menu"
SET "component" = 'iot/rule/databridge/index',
    "component_name" = 'IoTDataBridge',
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2 AND "component" = 'iot/rule/data/index';

-- 4) 同一父级下同一 component 只允许一个可见入口（历史迁移留下的重复在这里收敛）
WITH ranked AS (
    SELECT "id",
           ROW_NUMBER() OVER (PARTITION BY "parent_id", "component" ORDER BY "id") AS position
    FROM "system_menu"
    WHERE "type" = 2
      AND "status" = 1
      AND "visible" = TRUE
      AND "component" IN ('generated/IotDevice/index', 'generated/IotProduct/index')
)
UPDATE "system_menu" menu
SET "status" = 0,
    "visible" = FALSE,
    "update_time" = CURRENT_TIMESTAMP
FROM ranked
WHERE menu."id" = ranked."id"
  AND ranked.position > 1;

-- 5) 指向已下线页面的入口停用：物模型并进设备/产品详情「装配」，OTA 与旧采集页已移除
UPDATE "system_menu"
SET "status" = 0,
    "visible" = FALSE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2
  AND "component" IN (
      'iot/thingmodel/index',
      'generated/IotThingModel/index',
      'generated/IotThingBinding/index',
      'iot/ota/firmware/index',
      'iot/collection/index',
      'generated/IotSimulator/index'
  );

-- 6) 单一可见资产入口排到第一位，与 iot-platform 的现役导航一致
UPDATE "system_menu"
SET "sort" = 1,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2
  AND "component" = 'generated/IotDevice/index'
  AND "status" = 1;
