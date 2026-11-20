-- 修复 V20261119_130000 遗留：PG 补齐的 WebSocket 渠道字典项被写成 status=0（停用），
-- 导致通知策略页面的「WebSocket 弹窗」渠道在下拉中不可用。
-- 新增迁移而非修改已应用迁移，遵守迁移卫生；幂等：仅更新仍然停用的行。
UPDATE "system_dict_data"
SET "status" = 1, "update_time" = CURRENT_TIMESTAMP
WHERE "dict_type" = 'iot_alert_receive_type' AND "value" = '4'
  AND "deleted" = 0 AND "status" <> 1;
