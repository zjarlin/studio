-- 修复 V20261119_130000 遗留：SQLite 桌面库的 WebSocket 渠道字典项若处于停用态，
-- 通知策略页面将无法选择该渠道。与 PG 同版本对齐。
-- 新增迁移而非修改已应用迁移，遵守迁移卫生；幂等：仅更新仍然停用的行。
UPDATE system_dict_data
SET status = 1, update_time = CURRENT_TIMESTAMP
WHERE dict_type = 'iot_alert_receive_type' AND value = '4'
  AND deleted = 0 AND status <> 1;
