-- 组件名不再拼协议。
--
-- 2026-12 起 `iot_component_catalog.title` 的派生规则只有一项：**物模型标题**。
-- 改造前向导把这列写成「协议名 · 物模型标题」（`ComponentWizard` 的 `derivedTitle`
-- 与 `capabilityMigration.ts` 的 `componentTitleOf` 各拼一次），于是组件库的
-- 「组件」列显示成 `modbus-tcp · 电表物模型组件`，而「协议」列在同一行又显示
-- `modbus-tcp` —— 同一事实存了两份，按协议名搜索还会命中标题。
--
-- 这里把存量标题里的协议前缀剥掉。判据是**按行取该组件自己的协议码**，不是
-- 「凡是含 · 就切」：物模型标题本身可以带 ` · `（例如「水泵 · 1 号」），
-- 无条件按首个分隔符切会截断那些标题。只裁 `title` 以 `<prefix> · ` 开头的那一段，
-- 裁完为空的行保持原样（不写空标题）。
--
-- 前缀候选两个：`protocolCode`（`modbus-tcp`）与 `driverId` 去掉 `plc4x:` 命名空间后的
-- 短名（`s7`）。历史标题拼的是**界面展示名**，对 PLC4X 驱动它等于 `code`，对 MQTT / OPC UA
-- 则是 `MQTT` / `OPC UA` —— 后者的大小写与 `protocolCode` 不同，所以匹配一律走 `lower()`。
--
-- 组件实例上的 `title` 是保存时从组件定义复制的一份，同样带着旧前缀，一起裁。
-- 幂等：第一次裁完前缀，第二次找不到前缀就什么都不做。

UPDATE iot_component_catalog AS c
   SET title = substr(c.title, length(p.prefix_key) + 1),
       updated_at = now()
  FROM (
        SELECT id,
               CASE
                   WHEN lower(title) LIKE (lower(protocol_configuration::jsonb ->> 'protocolCode') || ' · ') || '%'
                       THEN (protocol_configuration::jsonb ->> 'protocolCode') || ' · '
                   WHEN lower(title) LIKE (lower(regexp_replace(protocol_configuration::jsonb ->> 'driverId', '^.*:', '')) || ' · ') || '%'
                       THEN regexp_replace(protocol_configuration::jsonb ->> 'driverId', '^.*:', '') || ' · '
                   ELSE NULL
               END AS prefix_key
          FROM iot_component_catalog
       ) AS p
 WHERE p.id = c.id
   AND p.prefix_key IS NOT NULL
   AND length(c.title) > length(p.prefix_key);

-- 实例标题：同一规则，前缀取它自己的 `protocol_configuration`。
UPDATE iot_component_instance AS i
   SET title = substr(i.title, length(p.prefix_key) + 1)
  FROM (
        SELECT id,
               CASE
                   WHEN lower(title) LIKE (lower(protocol_configuration::jsonb ->> 'protocolCode') || ' · ') || '%'
                       THEN (protocol_configuration::jsonb ->> 'protocolCode') || ' · '
                   WHEN lower(title) LIKE (lower(regexp_replace(protocol_configuration::jsonb ->> 'driverId', '^.*:', '')) || ' · ') || '%'
                       THEN regexp_replace(protocol_configuration::jsonb ->> 'driverId', '^.*:', '') || ' · '
                   ELSE NULL
               END AS prefix_key
          FROM iot_component_instance
         WHERE protocol_configuration IS NOT NULL
           AND protocol_configuration <> 'null'
       ) AS p
 WHERE p.id = i.id
   AND p.prefix_key IS NOT NULL
   AND length(i.title) > length(p.prefix_key);
