-- =====================================================================
-- 物模型配置重组：从 property_spec / service_spec 中提取协议字段到 protocol_spec
--
-- 目标结构：
--   protocol_spec = { "modbus": { "offset": 0 }, "s7": { "area":"DB", ... } }
--   property_spec = {}            （清空，未来扩展预留）
--   event_spec    = {}            （清空，未来扩展预留）
--   service_spec  = { "value": "1" }  （精简为单层固定写值）
--
-- 原字段对照：
--   属性 PROPERTY (type='1')：
--     property_spec.offset                → protocol_spec.modbus.offset
--     property_spec.s7Area                → protocol_spec.s7.area
--     property_spec.s7AreaNumber          → protocol_spec.s7.areaNumber
--     property_spec.s7ByteOffset          → protocol_spec.s7.byteOffset
--     property_spec.s7BitOffset           → protocol_spec.s7.bitOffset
--     property_spec.type/unit/accessMode   → 删除（实体列已有）
--     property_spec.min/max/step/enumValues → 删除（无业务使用）
--
--   服务 SERVICE (type='3')：
--     service_spec.inputParams[0].value   → service_spec.value
--     service_spec.inputParams[0].offset  → protocol_spec.modbus.offset
--     service_spec.inputParams[0].s7Area 等 → protocol_spec.s7.*
--     service_spec.callType / inputParams / outputParams → 删除
--
--   事件 EVENT (type='2')：
--     event_spec.level / outputParams      → 删除（无业务使用）
--     event_spec                           → {}
--
-- 幂等：所有 UPDATE 均按条件检查，可重复执行。
-- =====================================================================

-- 1. 新增 protocol_spec 列
ALTER TABLE "iot_thing_model" ADD COLUMN IF NOT EXISTS "protocol_spec" TEXT;

-- =====================================================================
-- 2. 属性 PROPERTY (type='1')：提取协议字段 → protocol_spec，property_spec 置为 {}
-- =====================================================================
UPDATE "iot_thing_model" SET
    "protocol_spec" = CASE
        WHEN "property_spec" IS NOT NULL AND "property_spec" != '{}'
        THEN (
            SELECT jsonb_strip_nulls(jsonb_build_object(
                'modbus', CASE WHEN j."property_spec" ? 'offset'
                    THEN jsonb_build_object(
                        'offset', (j."property_spec"->>'offset')::int
                    ) END,
                's7', CASE WHEN j."property_spec" ? 's7ByteOffset' OR j."property_spec" ? 's7Area'
                    THEN jsonb_strip_nulls(jsonb_build_object(
                        'area',        j."property_spec"->>'s7Area',
                        'areaNumber',  (j."property_spec"->>'s7AreaNumber')::int,
                        'byteOffset',  (j."property_spec"->>'s7ByteOffset')::int,
                        'bitOffset',   (j."property_spec"->>'s7BitOffset')::int
                    ))
                END
            ))
            FROM (SELECT "property_spec"::jsonb) AS j("property_spec")
        )::text
        ELSE NULL
    END,
    "property_spec" = '{}'
WHERE "type" = '1'
  AND "property_spec" IS NOT NULL
  AND "property_spec" != '{}';

-- =====================================================================
-- 3. 事件 EVENT (type='2')：event_spec 清空为 {}
-- =====================================================================
UPDATE "iot_thing_model" SET
    "event_spec" = '{}'
WHERE "type" = '2'
  AND "event_spec" IS NOT NULL
  AND "event_spec" != '{}';

-- =====================================================================
-- 4. 服务 SERVICE (type='3')：提取 inputParams[0] → protocol_spec + service_spec.value
--    原有 callType / inputParams / outputParams 全部丢弃
-- =====================================================================
UPDATE "iot_thing_model" SET
    "protocol_spec" = CASE
        WHEN "service_spec" IS NOT NULL
         AND "service_spec" != '{}'
         AND "service_spec"::jsonb ? 'inputParams'
         AND jsonb_array_length("service_spec"::jsonb->'inputParams') > 0
        THEN (
            SELECT jsonb_strip_nulls(jsonb_build_object(
                'modbus', CASE WHEN j."param" ? 'offset'
                    THEN jsonb_build_object(
                        'offset', (j."param"->>'offset')::int
                    ) END,
                's7', CASE WHEN j."param" ? 's7ByteOffset' OR j."param" ? 's7Area'
                    THEN jsonb_strip_nulls(jsonb_build_object(
                        'area',        j."param"->>'s7Area',
                        'areaNumber',  (j."param"->>'s7AreaNumber')::int,
                        'byteOffset',  (j."param"->>'s7ByteOffset')::int,
                        'bitOffset',   (j."param"->>'s7BitOffset')::int
                    ))
                END
            ))
            FROM (
                SELECT ("service_spec"::jsonb -> 'inputParams' -> 0) AS "param"
            ) AS j("param")
        )::text
        ELSE NULL
    END,
    "service_spec" = CASE
        WHEN "service_spec" IS NOT NULL
         AND "service_spec" != '{}'
         AND "service_spec"::jsonb ? 'inputParams'
         AND jsonb_array_length("service_spec"::jsonb->'inputParams') > 0
        THEN jsonb_build_object(
            'value', "service_spec"::jsonb->'inputParams'->0->>'value'
        )::text
        ELSE '{}'
    END
WHERE "type" = '3'
  AND "service_spec" IS NOT NULL
  AND ("service_spec"::jsonb ? 'inputParams')
  AND jsonb_array_length("service_spec"::jsonb->'inputParams') > 0;

-- =====================================================================
-- 5. 清理 protocol_spec 中空对象的行：jsonb_strip_nulls 在 modbus/s7 均为 null 时
--    会产生 {}（空对象），将其统一设为 NULL 以与 "无协议配置" 语义一致。
-- =====================================================================
UPDATE "iot_thing_model" SET
    "protocol_spec" = NULL
WHERE "protocol_spec" IS NOT NULL
  AND NULLIF("protocol_spec", '') IS NOT NULL
  AND "protocol_spec"::jsonb = '{}'::jsonb;

-- 6. 表注释
COMMENT ON COLUMN "iot_thing_model"."protocol_spec" IS '协议配置。每协议一个子配置块，支持扩展。';
