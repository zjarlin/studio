-- 回填历史告警的空租户：`/iot/fault-alarm/process` 的契约内核按 tenant_id 查行，
-- 旧规则引擎写告警时把 tenant_id 写成了 NULL，导致这些告警在任何租户下都查不到，
-- 处理时报 1052014000「IoT 故障告警不存在」。
--
-- 租户从告警所属设备取（iot_device.tenant_id），与规则版本 / 设备的实际归属一致。
-- 新写入已由 rule-engine-service 从规则版本（缺失时回退设备）补上租户，本迁移只清洗旧行。
-- 幂等：只更新 tenant_id IS NULL 且设备有租户的行，重复执行无副作用。

UPDATE iot_fault_alarm a
SET tenant_id = d.tenant_id
FROM iot_device d
WHERE a.tenant_id IS NULL
  AND a.deleted = 0
  AND d.id = a.device_id
  AND d.tenant_id IS NOT NULL;
