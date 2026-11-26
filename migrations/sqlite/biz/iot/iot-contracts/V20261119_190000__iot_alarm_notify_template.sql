-- 告警站内信模板：与 PG V20261119_190000 对齐。
-- SQLite baseline 的 system_notify_template 无 type 列，故此处不写 type。
-- code 无唯一约束，用 WHERE NOT EXISTS + 无 FROM 常量行保证幂等（空表也能插入）。

INSERT INTO "system_notify_template" (
    "id", "create_time", "update_time", "updater", "creator", "remark",
    "status", "name", "code", "content", "params"
)
SELECT
    COALESCE((SELECT MAX("id") FROM "system_notify_template"), 0) + 1,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    1, 1,
    '告警通知站内信模板（通知策略站内信渠道使用）',
    1,
    '告警通知',
    'alarm_notify',
    '{{content}}',
    '["content"]'
WHERE NOT EXISTS (SELECT 1 FROM "system_notify_template" WHERE "code" = 'alarm_notify');
