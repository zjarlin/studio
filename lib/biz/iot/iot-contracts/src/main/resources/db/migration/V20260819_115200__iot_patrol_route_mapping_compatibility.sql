-- 兼容仍按旧生成关系名访问的滚动实例，数据统一落到历史映射表。
CREATE OR REPLACE VIEW "iot_patrol_point_iot_patrol_route" AS
SELECT
    "patrol_route_id" AS "iot_patrol_route_id",
    "iot_patrol_point_id"
FROM "patrol_route_route_point_mapping";
