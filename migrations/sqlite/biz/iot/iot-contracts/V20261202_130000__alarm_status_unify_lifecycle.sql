-- 与 PostgreSQL 的 V20261202_130000__alarm_status_unify_lifecycle.sql 对应。
-- lifecycle_state 合并进 alarm_status（三态 ACTIVE/ACKNOWLEDGED/RECOVERED）。

UPDATE "iot_fault_alarm"
   SET "alarm_status" = CASE
         WHEN "lifecycle_state" IN ('ACTIVE', 'ACKNOWLEDGED', 'RECOVERED') THEN "lifecycle_state"
         WHEN "alarm_status" IN ('RECOVERED', 'CLOSED') THEN 'RECOVERED'
         ELSE 'ACTIVE'
       END
 WHERE "lifecycle_state" IS NOT NULL
    OR "alarm_status" IS NULL
    OR "alarm_status" = 'CLOSED';

INSERT INTO system_dict_data (dict_type, label, value, sort, status, deleted, create_time)
SELECT 'iot_fault_alarm_status', '已确认', 'ACKNOWLEDGED', 15, 1, 0, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM system_dict_data WHERE dict_type='iot_fault_alarm_status' AND value='ACKNOWLEDGED' AND deleted=0);

DROP INDEX IF EXISTS idx_iot_fault_alarm_lifecycle;
ALTER TABLE "iot_fault_alarm" DROP COLUMN "lifecycle_state";
