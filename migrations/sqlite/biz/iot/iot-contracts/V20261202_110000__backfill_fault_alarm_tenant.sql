-- 回填历史告警的空租户：语义与 PG V20261202_110000 完全一致。
-- `/iot/fault-alarm/process` 的契约内核按 tenant_id 查行，旧规则引擎写入 NULL
-- 会让告警在任何租户下都查不到（1052014000「IoT 故障告警不存在」）。
--
-- 租户从所属设备取；只更新 tenant_id IS NULL 且设备有租户的行，重复执行无副作用。

UPDATE iot_fault_alarm
SET tenant_id = (
    SELECT d.tenant_id FROM iot_device d
    WHERE d.id = iot_fault_alarm.device_id
  )
WHERE tenant_id IS NULL
  AND deleted = 0
  AND EXISTS (
    SELECT 1 FROM iot_device d
    WHERE d.id = iot_fault_alarm.device_id
      AND d.tenant_id IS NOT NULL
  );
