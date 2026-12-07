-- 组件名不再拼协议（判据与历史背景见 PG 侧同名迁移）。
--
-- 方言差异：SQLite 没有 `jsonb ->>`，用 `json_extract`；也没有 `UPDATE ... FROM` 的
-- 列别名形态，所以先把「每行的前缀」算成一张 CTE，再用子查询取值。
--
-- 组件定义与组件实例两张表的标题都要裁：实例上的 `title` 是保存时从定义复制的一份。
-- 前缀候选仍是 `protocolCode` 与 `driverId` 去掉 `plc4x:` 后的短名，匹配一律 `lower()`
-- （MQTT / OPC UA 的展示名是 `MQTT` / `OPC UA`，与 `protocolCode` 大小写不同）；
-- 前缀只在本行自己的标题命中时才生效，`length(title) > length(prefix)` 保证裁完非空。
-- 幂等：第一次裁完前缀，第二次找不到前缀就不会命中。

WITH catalog_prefix AS (
    SELECT c.id,
           CASE
               WHEN lower(c.title) LIKE (lower(json_extract(c.protocol_configuration, '$.protocolCode')) || ' · ') || '%'
                   THEN json_extract(c.protocol_configuration, '$.protocolCode') || ' · '
               WHEN lower(c.title) LIKE (lower(replace(json_extract(c.protocol_configuration, '$.driverId'), 'plc4x:', '')) || ' · ') || '%'
                   THEN replace(json_extract(c.protocol_configuration, '$.driverId'), 'plc4x:', '') || ' · '
               ELSE NULL
           END AS value
      FROM iot_component_catalog AS c
)
UPDATE iot_component_catalog
   SET title = substr(title, length((SELECT value FROM catalog_prefix WHERE catalog_prefix.id = iot_component_catalog.id)) + 1),
       updated_at = (unixepoch('subsec') * 1000)
 WHERE (SELECT value FROM catalog_prefix WHERE catalog_prefix.id = iot_component_catalog.id) IS NOT NULL
   AND length(title) > length((SELECT value FROM catalog_prefix WHERE catalog_prefix.id = iot_component_catalog.id));

WITH instance_prefix AS (
    SELECT i.id,
           CASE
               WHEN lower(i.title) LIKE (lower(json_extract(i.protocol_configuration, '$.protocolCode')) || ' · ') || '%'
                   THEN json_extract(i.protocol_configuration, '$.protocolCode') || ' · '
               WHEN lower(i.title) LIKE (lower(replace(json_extract(i.protocol_configuration, '$.driverId'), 'plc4x:', '')) || ' · ') || '%'
                   THEN replace(json_extract(i.protocol_configuration, '$.driverId'), 'plc4x:', '') || ' · '
               ELSE NULL
           END AS value
      FROM iot_component_instance AS i
     WHERE i.protocol_configuration IS NOT NULL
)
UPDATE iot_component_instance
   SET title = substr(title, length((SELECT value FROM instance_prefix WHERE instance_prefix.id = iot_component_instance.id)) + 1)
 WHERE (SELECT value FROM instance_prefix WHERE instance_prefix.id = iot_component_instance.id) IS NOT NULL
   AND length(title) > length((SELECT value FROM instance_prefix WHERE instance_prefix.id = iot_component_instance.id));
