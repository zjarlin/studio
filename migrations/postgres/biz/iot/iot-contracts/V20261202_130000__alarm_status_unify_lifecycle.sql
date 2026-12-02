-- 把 lifecycle_state 合并进 alarm_status：alarm_status 成为告警状态的唯一列，
-- 值域扩为三态 ACTIVE / ACKNOWLEDGED / RECOVERED（lifecycle_state 退役）。
--
-- 为什么不反过来保留 lifecycle_state：低代码契约（R__lowcode_runtime_contract_lib_biz_iot）
-- 的 MODEL:iotFaultAlarm 只声明了 alarmStatus（listVisible/formVisible + 字典 + EQ 查询），
-- 根本没有 lifecycleState。删 alarm_status 会让元数据驱动的 CRUD 页面整列空白；
-- 合并到 alarm_status 则元数据一字不改就能显示三态。
--
-- CLOSED 是旧字典里的历史值，本轮统一收敛：已关闭按 RECOVERED 看待（V20261202_120000
-- 早已把 CLOSED 的历史行 lifecycle_state 写成 RECOVERED），保证两列合并后不 resurrect。

-- 1. 三态回填：优先取 lifecycle_state（已归一）；缺值时按旧 alarm_status 兜底。
UPDATE "iot_fault_alarm"
   SET "alarm_status" = CASE
         WHEN "lifecycle_state" IN ('ACTIVE', 'ACKNOWLEDGED', 'RECOVERED') THEN "lifecycle_state"
         WHEN "alarm_status" IN ('RECOVERED', 'CLOSED') THEN 'RECOVERED'
         ELSE 'ACTIVE'
       END
 WHERE "lifecycle_state" IS NOT NULL
    OR "alarm_status" IS NULL
    OR "alarm_status" = 'CLOSED';

-- 2. 字典补 ACKNOWLEDGED（已确认）。旧字典只有 ACTIVE/RECOVERED/CLOSED。
INSERT INTO "system_dict_data" (
    "id", "sort", "label", "value", "dict_type", "status",
    "color_type", "css_class", "remark", "creator", "create_time",
    "updater", "update_time", "deleted"
)
SELECT
    9411099, 15, '已确认', 'ACKNOWLEDGED', 'iot_fault_alarm_status', 0,
    '', '', NULL, NULL, CURRENT_TIMESTAMP, NULL, CURRENT_TIMESTAMP, 0
WHERE NOT EXISTS (
    SELECT 1 FROM "system_dict_data"
    WHERE "dict_type" = 'iot_fault_alarm_status' AND "value" = 'ACKNOWLEDGED'
);

-- 3. 索引引用了待删列，先摘掉再 DROP COLUMN。
DROP INDEX IF EXISTS idx_iot_fault_alarm_lifecycle;
ALTER TABLE "iot_fault_alarm" DROP COLUMN IF EXISTS "lifecycle_state";
