INSERT INTO "system_notify_template" (
    "id",
    "create_time",
    "update_time",
    "updater",
    "creator",
    "remark",
    "status",
    "name",
    "code",
    "content",
    "params"
)
SELECT
    COALESCE(MAX("id"), 0) + 1,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    1,
    1,
    '维修任务站内信模板',
    0,
    '维修任务通知',
    'repair',
    '维修任务 {{taskText}} {{actionText}}，当前状态：{{statusText}}{{faultDescriptionText}}，处理时间：{{handleTime}}{{operatorText}}{{dispatcherText}}{{contentText}}',
    '["taskText","actionText","statusText","faultDescriptionText","handleTime","operatorText","dispatcherText","contentText"]'::jsonb
FROM "system_notify_template"
ON CONFLICT ("code") DO UPDATE SET
    "update_time" = CURRENT_TIMESTAMP,
    "remark" = EXCLUDED."remark",
    "status" = EXCLUDED."status",
    "name" = EXCLUDED."name",
    "content" = EXCLUDED."content",
    "params" = EXCLUDED."params";
