-- 西门子 S7 驱动合并（判据与 PG 侧同名迁移一致）。
--
-- 2026-12-09 现场：新建组件的协议级联只剩 `S7-200 SMART`，驱动运行时页却同时显示
-- `siemens-s7` 与 `siemens-s7-200smart` 两张已启用卡片。注册表自始有两个 S7 协议，
-- 级联目录又手写了 `s7` 条目并缺少别名过滤，两条入口本来就不是同一份数据。
--
-- 本迁移把存量连接、组件库、组件实例与装配本体的旧 S7 名称收敛到
-- `siemens-s7-200smart`。旧 `s7` / `siemens-s7` 连接补 `model=S1200`，保持合并前
-- 默认 S1200（PDU 480）的握手行为；合并后驱动缺省是 S200Smart（PDU 240）。
-- `component_key` 不动：它是组件身份，被实例与装配边按值引用，静默改 key 会挂空。
--
-- SQLite 没有 `regexp_replace`：用 `CASE` 剥 `plc4x:` 前缀，再用 `replace` 把
-- 下划线与空格归一成连字符。重复执行时旧值已不存在，所有条件命中 0 行。

-- 先补 model：判据只看 driver_id / protocol_code 是否是合并前默认 S1200 的旧名
-- （s7 / siemens / siemens-s7 / s7-1200 / s7-1500 / s7-300 / s7-400），不看连接串 scheme。
-- `s7-200smart` / `s7-200-smart` 本来就对应 S200Smart，不能补成 S1200。
UPDATE iot_connection
   SET connection_string = connection_string
       || CASE WHEN instr(connection_string, '?') > 0 THEN '&model=S1200' ELSE '?model=S1200' END,
       updated_at = (unixepoch('subsec') * 1000)
 WHERE lower(connection_string) NOT LIKE '%?model=%'
   AND lower(connection_string) NOT LIKE '%&model=%'
   AND (
     replace(replace(
       CASE WHEN lower(trim(driver_id)) LIKE 'plc4x:%'
            THEN substr(lower(trim(driver_id)), 7)
            ELSE lower(trim(driver_id)) END,
       '_', '-'), ' ', '-')
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400')
     OR replace(replace(
       CASE WHEN lower(trim(protocol_code)) LIKE 'plc4x:%'
            THEN substr(lower(trim(protocol_code)), 7)
            ELSE lower(trim(protocol_code)) END,
       '_', '-'), ' ', '-')
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400')
   );

-- 身份与连接串 scheme 改规范名；`:` 之后原文（`:cotp://` / `://`、主机端口、参数）不动。
UPDATE iot_connection
   SET driver_id = CASE
         WHEN replace(replace(
           CASE WHEN lower(trim(driver_id)) LIKE 'plc4x:%'
                THEN substr(lower(trim(driver_id)), 7)
                ELSE lower(trim(driver_id)) END,
           '_', '-'), ' ', '-')
           IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
           THEN 'plc4x:siemens-s7-200smart'
         ELSE driver_id
       END,
       protocol_code = CASE
         WHEN replace(replace(
           CASE WHEN lower(trim(protocol_code)) LIKE 'plc4x:%'
                THEN substr(lower(trim(protocol_code)), 7)
                ELSE lower(trim(protocol_code)) END,
           '_', '-'), ' ', '-')
           IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
           THEN 'siemens-s7-200smart'
         ELSE protocol_code
       END,
       connection_string = CASE
         WHEN instr(connection_string, ':') > 0
              AND replace(replace(
                CASE WHEN lower(trim(substr(connection_string, 1, instr(connection_string, ':') - 1))) LIKE 'plc4x:%'
                     THEN substr(lower(trim(substr(connection_string, 1, instr(connection_string, ':') - 1))), 7)
                     ELSE lower(trim(substr(connection_string, 1, instr(connection_string, ':') - 1))) END,
                '_', '-'), ' ', '-')
                IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
           THEN 'siemens-s7-200smart' || substr(connection_string, instr(connection_string, ':'))
         ELSE connection_string
       END,
       updated_at = (unixepoch('subsec') * 1000)
 WHERE replace(replace(
         CASE WHEN lower(trim(driver_id)) LIKE 'plc4x:%'
              THEN substr(lower(trim(driver_id)), 7)
              ELSE lower(trim(driver_id)) END,
         '_', '-'), ' ', '-')
         IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
    OR replace(replace(
         CASE WHEN lower(trim(protocol_code)) LIKE 'plc4x:%'
              THEN substr(lower(trim(protocol_code)), 7)
              ELSE lower(trim(protocol_code)) END,
         '_', '-'), ' ', '-')
         IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
    OR (
      instr(connection_string, ':') > 0
      AND replace(replace(
        CASE WHEN lower(trim(substr(connection_string, 1, instr(connection_string, ':') - 1))) LIKE 'plc4x:%'
             THEN substr(lower(trim(substr(connection_string, 1, instr(connection_string, ':') - 1))), 7)
             ELSE lower(trim(substr(connection_string, 1, instr(connection_string, ':') - 1))) END,
        '_', '-'), ' ', '-')
        IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
    );

-- 组件库：协议快照是 TEXT。只改对象；数组 / 标量 / null 原样保留。
UPDATE iot_component_catalog
   SET protocol_configuration = json_set(
         json_set(protocol_configuration, '$.driverId', 'plc4x:siemens-s7-200smart'),
         '$.protocolCode', 'siemens-s7-200smart'
       ),
       updated_at = (unixepoch('subsec') * 1000)
 WHERE protocol_configuration IS NOT NULL
   AND json_valid(protocol_configuration)
   AND json_type(protocol_configuration) = 'object'
   AND (
     replace(replace(
       CASE WHEN lower(trim(json_extract(protocol_configuration, '$.driverId'))) LIKE 'plc4x:%'
            THEN substr(lower(trim(json_extract(protocol_configuration, '$.driverId'))), 7)
            ELSE lower(trim(json_extract(protocol_configuration, '$.driverId'))) END,
       '_', '-'), ' ', '-')
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
     OR replace(replace(
       CASE WHEN lower(trim(json_extract(protocol_configuration, '$.protocolCode'))) LIKE 'plc4x:%'
            THEN substr(lower(trim(json_extract(protocol_configuration, '$.protocolCode'))), 7)
            ELSE lower(trim(json_extract(protocol_configuration, '$.protocolCode'))) END,
       '_', '-'), ' ', '-')
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
   );

-- 组件实例：同一口径。没有 updated_at 列，只改快照。
UPDATE iot_component_instance
   SET protocol_configuration = json_set(
         json_set(protocol_configuration, '$.driverId', 'plc4x:siemens-s7-200smart'),
         '$.protocolCode', 'siemens-s7-200smart'
       )
 WHERE protocol_configuration IS NOT NULL
   AND json_valid(protocol_configuration)
   AND json_type(protocol_configuration) = 'object'
   AND (
     replace(replace(
       CASE WHEN lower(trim(json_extract(protocol_configuration, '$.driverId'))) LIKE 'plc4x:%'
            THEN substr(lower(trim(json_extract(protocol_configuration, '$.driverId'))), 7)
            ELSE lower(trim(json_extract(protocol_configuration, '$.driverId'))) END,
       '_', '-'), ' ', '-')
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
     OR replace(replace(
       CASE WHEN lower(trim(json_extract(protocol_configuration, '$.protocolCode'))) LIKE 'plc4x:%'
            THEN substr(lower(trim(json_extract(protocol_configuration, '$.protocolCode'))), 7)
            ELSE lower(trim(json_extract(protocol_configuration, '$.protocolCode'))) END,
       '_', '-'), ' ', '-')
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
   );

-- 装配本体：同一口径。
UPDATE iot_assembly_state
   SET protocol_configuration = json_set(
         json_set(protocol_configuration, '$.driverId', 'plc4x:siemens-s7-200smart'),
         '$.protocolCode', 'siemens-s7-200smart'
       ),
       updated_at = (unixepoch('subsec') * 1000)
 WHERE protocol_configuration IS NOT NULL
   AND json_valid(protocol_configuration)
   AND json_type(protocol_configuration) = 'object'
   AND (
     replace(replace(
       CASE WHEN lower(trim(json_extract(protocol_configuration, '$.driverId'))) LIKE 'plc4x:%'
            THEN substr(lower(trim(json_extract(protocol_configuration, '$.driverId'))), 7)
            ELSE lower(trim(json_extract(protocol_configuration, '$.driverId'))) END,
       '_', '-'), ' ', '-')
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
     OR replace(replace(
       CASE WHEN lower(trim(json_extract(protocol_configuration, '$.protocolCode'))) LIKE 'plc4x:%'
            THEN substr(lower(trim(json_extract(protocol_configuration, '$.protocolCode'))), 7)
            ELSE lower(trim(json_extract(protocol_configuration, '$.protocolCode'))) END,
       '_', '-'), ' ', '-')
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
   );
