UPDATE "system_notify_template"
SET "content" = E'任务编号：{{taskText}}\n操作：{{actionText}}\n当前状态：{{statusText}}{{faultDescriptionText}}\n处理时间：{{handleTime}}{{operatorText}}{{dispatcherText}}{{contentText}}',
    "update_time" = CURRENT_TIMESTAMP
WHERE "code" = 'repair';
