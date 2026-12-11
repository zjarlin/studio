-- 西门子 S7 驱动合并：`siemens-s7` / `s7` 等旧名统一到 `siemens-s7-200smart`。
--
-- ## 缺陷证据（2026-12-09 现场）
--
-- 新建组件的协议级联里「西门子 S7」只剩 `S7-200 SMART`，驱动运行时页却同时显示
-- `siemens-s7` 与 `siemens-s7-200smart` 两张已启用卡片。根因不是同一份数据被渲染了
-- 两次，而是两条入口本来就不是同一份：
--   - 级联器读 `PLC4X_EXAMPLES` 手写目录（其中还有 `s7` 条目），再按注册表过滤；
--   - 运行时列表直接读 `BUILTIN_DRIVERS`，而注册表里自始就注册了两个 S7 协议。
-- 同时 `visibleDriversWithRuntime()` 缺少 `plc4x:s7 → plc4x:siemens-s7` 的别名判断，
-- 把级联器里的 `plc4x:s7` 静默丢掉，于是看起来像是「只剩 200 SMART」。
--
-- ## 本迁移做什么
--
-- 1. `iot_connection` 的 `driver_id` / `protocol_code` / 连接串 scheme 改成规范名；
-- 2. 旧 `s7` / `siemens-s7` 连接补 `model=S1200`：合并前这两个协议默认 S1200
--    （Setup Communication 请求 PDU 480），合并后驱动缺省是 S200Smart（PDU 240）。
--    不补这一项，现场旧连接升级后会按 200 SMART 握手；字符串头语义也已按机型分叉，
--    不能靠「PDU 小一点应该也能连」赌。
-- 3. 组件库 / 组件实例 / 装配本体的 JSON 快照里的 `driverId` 与 `protocolCode`
--    一并改写，页面重开时不再引用旧协议。
--
-- `component_key` 不改：它是组件身份，被实例的 `component_key` 与装配边按值引用；
-- 静默改 key 会让引用挂空。旧 key 保留，下次保存由页面按合并后的协议重新派生。
--
-- 幂等：第二次执行时旧值已不存在，所有条件命中 0 行。

-- 先补 model：判据只看 driver_id / protocol_code 是否是**合并前默认 S1200 的旧名**
-- （s7 / siemens / siemens-s7 / s7-1200 / s7-1500 / s7-300 / s7-400），不看连接串 scheme。
-- `s7-200smart` / `s7-200-smart` 这类写法本来就对应 S200Smart，不能补成 S1200。
-- 连接串 scheme 已经不是旧名、但身份仍是旧协议的行（例如 UI 已把串改写成规范式、驱动没跟），
-- 其握手行为在合并前仍按旧驱动默认值执行，所以也要补。
-- 已有 `model=` 的串（含 `?model=` / `&model=`）保持用户显式选择，不覆盖。
UPDATE iot_connection
   SET connection_string = connection_string
       || CASE WHEN strpos(connection_string, '?') > 0 THEN '&model=S1200' ELSE '?model=S1200' END,
       updated_at = now()
 WHERE lower(connection_string) NOT LIKE '%?model=%'
   AND lower(connection_string) NOT LIKE '%&model=%'
   AND (
     regexp_replace(regexp_replace(lower(trim(driver_id)), '^plc4x:', ''), '[\s_]+', '-', 'g')
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400')
     OR regexp_replace(regexp_replace(lower(trim(protocol_code)), '^plc4x:', ''), '[\s_]+', '-', 'g')
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400')
   );

-- 再把三处身份改成规范名。连接串只替换第一个 `:` 之前的 scheme，其余原文一字不动，
-- 保留 `:cotp://` / `://`、主机端口与查询参数。
UPDATE iot_connection
   SET driver_id = CASE
         WHEN regexp_replace(regexp_replace(lower(trim(driver_id)), '^plc4x:', ''), '[\s_]+', '-', 'g')
              IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
           THEN 'plc4x:siemens-s7-200smart'
         ELSE driver_id
       END,
       protocol_code = CASE
         WHEN regexp_replace(regexp_replace(lower(trim(protocol_code)), '^plc4x:', ''), '[\s_]+', '-', 'g')
              IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
           THEN 'siemens-s7-200smart'
         ELSE protocol_code
       END,
       connection_string = CASE
         WHEN strpos(connection_string, ':') > 0
              AND regexp_replace(
                    regexp_replace(
                      lower(trim(substr(connection_string, 1, strpos(connection_string, ':') - 1))),
                      '^plc4x:', ''
                    ),
                    '[\s_]+', '-', 'g'
                  )
                  IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
           THEN 'siemens-s7-200smart' || substr(connection_string, strpos(connection_string, ':'))
         ELSE connection_string
       END,
       updated_at = now()
 WHERE regexp_replace(regexp_replace(lower(trim(driver_id)), '^plc4x:', ''), '[\s_]+', '-', 'g')
         IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
    OR regexp_replace(regexp_replace(lower(trim(protocol_code)), '^plc4x:', ''), '[\s_]+', '-', 'g')
         IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
    OR (
      strpos(connection_string, ':') > 0
      AND regexp_replace(
            regexp_replace(
              lower(trim(substr(connection_string, 1, strpos(connection_string, ':') - 1))),
              '^plc4x:', ''
            ),
            '[\s_]+', '-', 'g'
          )
          IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
    );

-- 组件库：协议快照是 TEXT（不是 jsonb）。只改对象；数组 / 标量 / null 原样保留。
UPDATE iot_component_catalog
   SET protocol_configuration = jsonb_set(
         jsonb_set(
           protocol_configuration::jsonb,
           '{driverId}', to_jsonb('plc4x:siemens-s7-200smart'::text), true
         ),
         '{protocolCode}', to_jsonb('siemens-s7-200smart'::text), true
       )::text,
       updated_at = now()
 WHERE protocol_configuration IS NOT NULL
   AND protocol_configuration <> 'null'
   AND jsonb_typeof(protocol_configuration::jsonb) = 'object'
   AND (
     regexp_replace(
       regexp_replace(lower(trim(protocol_configuration::jsonb ->> 'driverId')), '^plc4x:', ''),
       '[\s_]+', '-', 'g'
     )
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
     OR regexp_replace(
       regexp_replace(lower(trim(protocol_configuration::jsonb ->> 'protocolCode')), '^plc4x:', ''),
       '[\s_]+', '-', 'g'
     )
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
   );

-- 组件实例：与组件库同一口径。没有 updated_at 列，只改快照。
UPDATE iot_component_instance
   SET protocol_configuration = jsonb_set(
         jsonb_set(
           protocol_configuration::jsonb,
           '{driverId}', to_jsonb('plc4x:siemens-s7-200smart'::text), true
         ),
         '{protocolCode}', to_jsonb('siemens-s7-200smart'::text), true
       )::text
 WHERE protocol_configuration IS NOT NULL
   AND protocol_configuration <> 'null'
   AND jsonb_typeof(protocol_configuration::jsonb) = 'object'
   AND (
     regexp_replace(
       regexp_replace(lower(trim(protocol_configuration::jsonb ->> 'driverId')), '^plc4x:', ''),
       '[\s_]+', '-', 'g'
     )
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
     OR regexp_replace(
       regexp_replace(lower(trim(protocol_configuration::jsonb ->> 'protocolCode')), '^plc4x:', ''),
       '[\s_]+', '-', 'g'
     )
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
   );

-- 装配本体：同一口径。
UPDATE iot_assembly_state
   SET protocol_configuration = jsonb_set(
         jsonb_set(
           protocol_configuration::jsonb,
           '{driverId}', to_jsonb('plc4x:siemens-s7-200smart'::text), true
         ),
         '{protocolCode}', to_jsonb('siemens-s7-200smart'::text), true
       )::text,
       updated_at = now()
 WHERE protocol_configuration IS NOT NULL
   AND protocol_configuration <> 'null'
   AND jsonb_typeof(protocol_configuration::jsonb) = 'object'
   AND (
     regexp_replace(
       regexp_replace(lower(trim(protocol_configuration::jsonb ->> 'driverId')), '^plc4x:', ''),
       '[\s_]+', '-', 'g'
     )
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
     OR regexp_replace(
       regexp_replace(lower(trim(protocol_configuration::jsonb ->> 'protocolCode')), '^plc4x:', ''),
       '[\s_]+', '-', 'g'
     )
       IN ('s7', 'siemens', 'siemens-s7', 's7-1200', 's7-1500', 's7-300', 's7-400', 's7-200smart', 's7-200-smart')
   );
