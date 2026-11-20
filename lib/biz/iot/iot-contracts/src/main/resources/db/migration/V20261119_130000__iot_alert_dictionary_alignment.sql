-- 告警字典口径对齐（PG）：与 studio/packages/biz/iot-alert 的新前端常量及 SQLite 桌面库保持一致。
--
-- 背景：历史种子里 PG 的 iot_alert_level 标签是 INFO/WARN/ERROR，SQLite 是提示/警告/错误；
-- iot_alert_receive_type 的 PG 版本缺少 WebSocket（value=4），而通知策略与实时弹窗都依赖该渠道。
-- 这里只改展示文案并补齐缺失项，不改 value（旧配置与历史数据靠 value 关联，不能漂移）。
-- 目标口径（双方言一致）：
--   iot_alert_level        1 提示 INFO / 3 警告 WARN / 5 错误 ERROR
--   iot_alert_receive_type 1 短信 / 2 邮件 / 3 站内信 / 4 WebSocket 弹窗
-- 幂等：每条都带 WHERE 条件，重复执行不产生副作用。

UPDATE "system_dict_data"
SET "label" = '提示 INFO', "update_time" = CURRENT_TIMESTAMP
WHERE "dict_type" = 'iot_alert_level' AND "value" = '1'
  AND "deleted" = 0 AND "label" <> '提示 INFO';

UPDATE "system_dict_data"
SET "label" = '警告 WARN', "update_time" = CURRENT_TIMESTAMP
WHERE "dict_type" = 'iot_alert_level' AND "value" = '3'
  AND "deleted" = 0 AND "label" <> '警告 WARN';

UPDATE "system_dict_data"
SET "label" = '错误 ERROR', "update_time" = CURRENT_TIMESTAMP
WHERE "dict_type" = 'iot_alert_level' AND "value" = '5'
  AND "deleted" = 0 AND "label" <> '错误 ERROR';

UPDATE "system_dict_data"
SET "label" = '邮件', "update_time" = CURRENT_TIMESTAMP
WHERE "dict_type" = 'iot_alert_receive_type' AND "value" = '2'
  AND "deleted" = 0 AND "label" <> '邮件';

UPDATE "system_dict_data"
SET "label" = 'WebSocket 弹窗', "update_time" = CURRENT_TIMESTAMP
WHERE "dict_type" = 'iot_alert_receive_type' AND "value" = '4'
  AND "deleted" = 0 AND "label" <> 'WebSocket 弹窗';

-- PG 历史种子只有 1 短信 / 2 邮箱 / 3 站内信，补第 4 项；id 取当前最大值 +1，避免与既有行冲突。
INSERT INTO "system_dict_data" (
    "create_time", "update_time", "id", "updater", "creator", "remark", "sort", "status",
    "deleted", "label", "value", "dict_type", "color_type", "css_class"
)
SELECT CURRENT_TIMESTAMP, CURRENT_TIMESTAMP,
       (SELECT COALESCE(MAX("id"), 0) + 1 FROM "system_dict_data"),
       1, 1, '告警实时弹窗（站内/WebSocket 渠道）', 40, 0, 0,
       'WebSocket 弹窗', '4', 'iot_alert_receive_type', 'primary', ''
WHERE NOT EXISTS (
    SELECT 1 FROM "system_dict_data"
    WHERE "dict_type" = 'iot_alert_receive_type' AND "value" = '4' AND "deleted" = 0
);
