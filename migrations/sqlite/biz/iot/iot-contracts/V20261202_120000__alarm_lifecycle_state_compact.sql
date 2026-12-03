-- 与 PostgreSQL 的 V20261202_120000__alarm_lifecycle_state_compact.sql 对应。
-- 生命周期状态机收敛为 ACTIVE / ACKNOWLEDGED / RECOVERED 三态。

UPDATE "iot_fault_alarm"
   SET "lifecycle_state" = 'RECOVERED'
 WHERE ("lifecycle_state" IS NULL OR "lifecycle_state" IN ('PENDING', 'FIRING', 'RECOVERING'))
   AND "alarm_status" IN ('RECOVERED', 'CLOSED');

UPDATE "iot_fault_alarm"
   SET "lifecycle_state" = 'ACTIVE'
 WHERE "lifecycle_state" IS NULL OR "lifecycle_state" IN ('PENDING', 'FIRING', 'RECOVERING');

UPDATE "iot_fault_alarm"
   SET "alarm_status" = 'ACTIVE'
 WHERE "alarm_status" IS NULL AND "lifecycle_state" = 'ACTIVE';
