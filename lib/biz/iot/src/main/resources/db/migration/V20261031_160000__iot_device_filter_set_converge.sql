-- 设备列表的筛选条件只允许「产品与设备」页真正会发的那几条，两个应用必须一致。
--
-- 背景：iotDevice 的查询条件只在 V20260826_200000_013__iot_baseline.sql 里种了
-- 一整批（activeTime/address/categoryBreadcrumbs/deviceStatus/deviceThreeColor/
-- deviceWorkStatus/image/...）。iot-platform 后来用应用级迁移收敛成
-- deviceName / serialNumber / categoryId / productId 四条，water-treatment 这类
-- 新应用没有那套迁移，于是元数据里留下 18 条，其中
-- deviceThreeColor / deviceWorkStatus 是 Jimmer 瞬态属性、映射不到数据库列，
-- 每次列表查询都被下推成 SQL，直接报
--   「查询条件 deviceThreeColor 指向瞬态属性，无法下推到数据库」
-- 「产品与设备」页因此在 water-treatment 打不开设备列表。
--
-- 这里把规则下沉到 IoT 业务库本身：任何依赖 //studio/lib/biz/iot 的应用都收敛到
-- 同一份筛选契约（studio/packages/iot 会发 deviceName/categoryId/productId），
-- 不再由各应用重复维护第二份迁移，也不再留瞬态条件。
--
-- 约定：
--   * 只删查询条件，不动字段、实体与既有数据；
--   * 幂等：重复执行结果相同。

DELETE FROM ${studioSchema}.lowcode_query_condition
WHERE query_id IN (
    SELECT query.id
    FROM ${studioSchema}.lowcode_query query
    JOIN ${studioSchema}.lowcode_model model ON model.id = query.model_id
    WHERE model.model_code = 'iotDevice'
      AND query.query_code NOT IN ('deviceName', 'serialNumber', 'categoryId', 'productId')
);

DELETE FROM ${studioSchema}.lowcode_query
WHERE model_id = (SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotDevice')
  AND query_code NOT IN ('deviceName', 'serialNumber', 'categoryId', 'productId');

UPDATE ${studioSchema}.lowcode_model
SET version = version + 1,
    update_time = CURRENT_TIMESTAMP
WHERE model_code = 'iotDevice';
