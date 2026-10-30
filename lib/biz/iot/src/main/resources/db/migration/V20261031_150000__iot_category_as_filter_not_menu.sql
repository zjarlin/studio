-- 产品分类 / 设备分类是「产品与设备」页里的筛选维度，不是独立菜单。
--
-- 背景：种子菜单把它们当成两个独立页面（generated/IotProductCategory、
-- generated/IotDeviceCategory），新应用初始化后侧栏就多出「产品分类」「设备分组」，
-- 而 studio/packages/iot 的页内已经提供了「管理分类」抽屉作为唯一维护入口。
-- iot-platform 当初用应用级迁移删掉了产品分类菜单，新应用没有那套迁移，
-- 于是同一件事在两个仓库各写一遍。这里把规则下沉到 IoT 业务库本身。
--
-- 约定：
--   * 只停用、不删除：菜单与角色授权数据保留，需要时可回滚；
--   * 分类的按钮权限（type=3）挂到「产品与设备」下，角色分配仍在同一处可见；
--   * 幂等：重复执行结果相同，不含随机/时间相关取值。

-- 1) 独立分类菜单停用隐藏
UPDATE "system_menu"
SET "status" = 0,
    "visible" = FALSE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2
  AND "component" IN (
      'generated/IotProductCategory/index',
      'generated/IotDeviceCategory/index'
  )
  AND ("status" <> 0 OR "visible" IS NOT FALSE);

-- 2) 分类的按钮权限迁到「产品与设备」菜单下：功能还在，只是不再占独立菜单。
WITH asset_menu AS (
    SELECT "id"
    FROM "system_menu"
    WHERE "type" = 2
      AND "component" = 'generated/IotDevice/index'
    ORDER BY "id"
    LIMIT 1
)
UPDATE "system_menu" child
SET "parent_id" = asset_menu."id",
    "update_time" = CURRENT_TIMESTAMP
FROM asset_menu
WHERE child."type" = 3
  AND child."parent_id" IN (
      SELECT "id"
      FROM "system_menu"
      WHERE "type" = 2
        AND "component" IN (
            'generated/IotProductCategory/index',
            'generated/IotDeviceCategory/index'
        )
  )
  AND child."parent_id" <> asset_menu."id";
