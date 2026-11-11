-- 告警配置表单的「告警级别 / 接收方式」在桌面 SQLite 库里缺种子，下拉全空。
-- 这里补齐两份运行时字典，并带上前端已使用的全部取值：
--   iot_alert_level        1 提示 / 3 警告 / 5 错误
--   iot_alert_receive_type 1 短信 / 2 邮箱 / 3 站内信 / 4 WebSocket 推送
INSERT INTO system_dict_type (id, name, type, status, deleted, create_time)
SELECT 8000000000200, 'IoT 告警级别', 'iot_alert_level', 1, 0, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM system_dict_type WHERE type = 'iot_alert_level' AND deleted = 0);

INSERT INTO system_dict_type (id, name, type, status, deleted, create_time)
SELECT 8000000000201, 'IoT 告警接收方式', 'iot_alert_receive_type', 1, 0, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM system_dict_type WHERE type = 'iot_alert_receive_type' AND deleted = 0);

INSERT INTO system_dict_data (id, dict_type, label, value, sort, status, deleted, color_type, css_class, remark, create_time)
SELECT 8100000000200, 'iot_alert_level', '提示', '1', 10, 1, 0, 'info', '', '提示：仅记录不打扰', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM system_dict_data WHERE dict_type = 'iot_alert_level' AND value = '1' AND deleted = 0);

INSERT INTO system_dict_data (id, dict_type, label, value, sort, status, deleted, color_type, css_class, remark, create_time)
SELECT 8100000000201, 'iot_alert_level', '警告', '3', 20, 1, 0, 'warning', '', '警告：需要关注', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM system_dict_data WHERE dict_type = 'iot_alert_level' AND value = '3' AND deleted = 0);

INSERT INTO system_dict_data (id, dict_type, label, value, sort, status, deleted, color_type, css_class, remark, create_time)
SELECT 8100000000202, 'iot_alert_level', '错误', '5', 30, 1, 0, 'danger', '', '错误：需要立即处理', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM system_dict_data WHERE dict_type = 'iot_alert_level' AND value = '5' AND deleted = 0);

INSERT INTO system_dict_data (id, dict_type, label, value, sort, status, deleted, color_type, css_class, remark, create_time)
SELECT 8100000000210, 'iot_alert_receive_type', '短信', '1', 10, 1, 0, '', '', '短信通知', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM system_dict_data WHERE dict_type = 'iot_alert_receive_type' AND value = '1' AND deleted = 0);

INSERT INTO system_dict_data (id, dict_type, label, value, sort, status, deleted, color_type, css_class, remark, create_time)
SELECT 8100000000211, 'iot_alert_receive_type', '邮箱', '2', 20, 1, 0, '', '', '邮件通知', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM system_dict_data WHERE dict_type = 'iot_alert_receive_type' AND value = '2' AND deleted = 0);

INSERT INTO system_dict_data (id, dict_type, label, value, sort, status, deleted, color_type, css_class, remark, create_time)
SELECT 8100000000212, 'iot_alert_receive_type', '站内信', '3', 30, 1, 0, '', '', '站内信通知', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM system_dict_data WHERE dict_type = 'iot_alert_receive_type' AND value = '3' AND deleted = 0);

INSERT INTO system_dict_data (id, dict_type, label, value, sort, status, deleted, color_type, css_class, remark, create_time)
SELECT 8100000000213, 'iot_alert_receive_type', 'WebSocket 推送', '4', 40, 1, 0, 'primary', '', '通过告警 WebSocket 通道实时弹窗提醒', CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM system_dict_data WHERE dict_type = 'iot_alert_receive_type' AND value = '4' AND deleted = 0);
