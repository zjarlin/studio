-- 告警站内信模板：通知策略的站内信渠道（DefaultNotifyChannelSender）以 code=alarm_notify
-- 发布站内消息，仅传 {{content}} 一个参数。缺此模板时投递会报「消息模板不存在」并留 FAILED 回执。
-- 幂等：按 code 冲突即更新，不重复插入。

INSERT INTO "system_notify_template" (
    "id", "create_time", "update_time", "updater", "creator", "remark",
    "status", "name", "code", "type", "content", "params"
)
SELECT
    COALESCE(MAX("id"), 0) + 1,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    1, 1,
    '告警通知站内信模板（通知策略站内信渠道使用）',
    1,
    '告警通知',
    'alarm_notify',
    2,
    '{{content}}',
    '["content"]'::jsonb
FROM "system_notify_template"
ON CONFLICT ("code") DO UPDATE SET
    "update_time" = CURRENT_TIMESTAMP,
    "remark" = EXCLUDED."remark",
    "status" = EXCLUDED."status",
    "name" = EXCLUDED."name",
    "content" = EXCLUDED."content",
    "params" = EXCLUDED."params";
