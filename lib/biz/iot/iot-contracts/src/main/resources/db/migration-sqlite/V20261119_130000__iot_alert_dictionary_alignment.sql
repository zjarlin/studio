-- 告警字典口径对齐（SQLite 桌面库）：与 PG 及通知策略前端常量保持一致。
--
-- 背景：桌面种子里 iot_alert_level 标签是提示/警告/错误，PG 是 INFO/WARN/ERROR；
-- 接收方式第 4 项在 SQLite 叫「WebSocket 推送」，通知策略页面统一叫「WebSocket 弹窗」。
-- 只改展示文案，不改 value（历史配置靠 value 关联）。目标口径（双方言一致）：
--   iot_alert_level        1 提示 INFO / 3 警告 WARN / 5 错误 ERROR
--   iot_alert_receive_type 1 短信 / 2 邮件 / 3 站内信 / 4 WebSocket 弹窗
-- 幂等：每条都带 WHERE 条件，重复执行不产生副作用。

UPDATE system_dict_data SET label = '提示 INFO'
WHERE dict_type = 'iot_alert_level' AND value = '1' AND deleted = 0 AND label <> '提示 INFO';

UPDATE system_dict_data SET label = '警告 WARN'
WHERE dict_type = 'iot_alert_level' AND value = '3' AND deleted = 0 AND label <> '警告 WARN';

UPDATE system_dict_data SET label = '错误 ERROR'
WHERE dict_type = 'iot_alert_level' AND value = '5' AND deleted = 0 AND label <> '错误 ERROR';

UPDATE system_dict_data SET label = '邮件'
WHERE dict_type = 'iot_alert_receive_type' AND value = '2' AND deleted = 0 AND label <> '邮件';

UPDATE system_dict_data SET label = 'WebSocket 弹窗'
WHERE dict_type = 'iot_alert_receive_type' AND value = '4' AND deleted = 0 AND label <> 'WebSocket 弹窗';
