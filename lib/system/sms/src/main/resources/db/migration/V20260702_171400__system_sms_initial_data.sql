INSERT INTO "system_sms_channel" ("create_time", "update_time", "id", "updater", "creator", "remark", "status", "signature", "code", "api_key", "api_secret", "callback_url") VALUES
    ('2021-03-31 11:53:10', '2024-08-04 08:53:26', 2, 1, NULL, '你要改哦，只有我可以用！！！！', 0, 'Ballcat', 'ALIYUN', 'LTAI5tCnKso2uG3kJ5gRav88', 'fGJ5SNXL7P1NHNRmJ7DJaMJGPyE55C', NULL),
    ('2021-04-13 00:23:14', '2022-03-27 20:29:49', 4, 1, 1, '123', 0, '测试渠道', 'DEBUG_DING_TALK', '696b5d8ead48071237e4aa5861ff08dbadb2b4ded1c688a7b7c9afc615579859', 'SEC5c4e5ff888bc8a9923ae47f59e7ccd30af1f14d93c55b4e2c9cb094e35aeed67', NULL),
    ('2024-09-30 08:53:45', '2024-09-30 08:55:01', 7, 1, 1, '', 0, 'mock腾讯云', 'TENCENT', '1 2', '2 3', '')
ON CONFLICT DO NOTHING;

INSERT INTO "system_sms_template" ("create_time", "update_time", "id", "updater", "creator", "remark", "status", "type", "code", "name", "content", "params", "api_template_id", "channel_id") VALUES
    ('2021-03-31 10:49:38', '2024-08-18 11:57:18', 2, 1, NULL, '测试备注', 0, 1, 'test_01', '测试验证码短信', '正在进行登录操作{operation}，您的验证码是{code}', '["operation","code"]'::jsonb, '4383920', 4),
    ('2021-03-31 11:56:30', '2021-04-10 01:22:02', 3, 1, NULL, NULL, 0, 1, 'test_02', '公告通知', '您的验证码{code}，该验证码5分钟内有效，请勿泄漏于他人！', '["code"]'::jsonb, 'SMS_207945135', 2),
    ('2021-04-10 01:07:21', '2024-08-18 11:57:07', 6, 1, 1, 'f哈哈哈', 0, 3, 'test-01', '测试模板', '哈哈哈 {name}', '["name"]'::jsonb, '4383920', 4),
    ('2021-04-13 00:29:53', '2024-09-30 00:56:24', 7, 1, 1, '哈哈哈哈', 0, 3, 'test-04', '测试下', '老鸡{name}，牛逼{code}', '["name","code"]'::jsonb, 'suibian', 7),
    ('2021-10-11 08:10:00', '2024-08-18 11:57:06', 8, 1, 1, NULL, 0, 1, 'user-sms-login', '前台用户短信登录', '您的验证码是{code}', '["code"]'::jsonb, '4372216', 4),
    ('2022-01-21 22:31:19', '2022-01-22 00:03:36', 9, 1, 1, NULL, 0, 2, 'bpm_task_assigned', '【工作流】任务被分配', '您收到了一条新的待办任务：{processInstanceName}-{taskName}，申请人：{startUserNickname}，处理链接：{detailUrl}', '["processInstanceName","taskName","startUserNickname","detailUrl"]'::jsonb, 'suibian', 4),
    ('2022-01-22 00:03:31', '2022-05-01 12:33:14', 10, 1, 1, NULL, 0, 2, 'bpm_process_instance_reject', '【工作流】流程被不通过', '您的流程被审批不通过：{processInstanceName}，原因：{reason}，查看链接：{detailUrl}', '["processInstanceName","reason","detailUrl"]'::jsonb, 'suibian', 4),
    ('2022-01-22 00:04:31', '2022-03-27 20:32:21', 11, 1, 1, NULL, 0, 2, 'bpm_process_instance_approve', '【工作流】流程被通过', '您的流程被审批通过：{processInstanceName}，查看链接：{detailUrl}', '["processInstanceName","detailUrl"]'::jsonb, 'suibian', 4),
    ('2022-04-10 23:22:49', '2024-08-18 11:57:04', 12, 1, 1, NULL, 0, 2, 'demo', '演示模板', '我就是测试一下下', '[]'::jsonb, 'biubiubiu', 4),
    ('2023-08-19 18:58:01', '2023-08-19 11:34:04', 14, 1, 1, '', 0, 1, 'user-update-mobile', '会员用户 - 修改手机', '您的验证码{code}，该验证码 5 分钟内有效，请勿泄漏于他人！', '["code"]'::jsonb, NULL, 4),
    ('2023-08-19 18:58:01', '2023-08-19 11:34:18', 15, 1, 1, '', 0, 1, 'user-update-password', '会员用户 - 修改密码', '您的验证码{code}，该验证码 5 分钟内有效，请勿泄漏于他人！', '["code"]'::jsonb, NULL, 4),
    ('2023-08-19 18:58:01', '2023-12-02 22:35:27', 16, 1, 1, '', 0, 1, 'user-reset-password', '会员用户 - 重置密码', '您的验证码{code}，该验证码 5 分钟内有效，请勿泄漏于他人！', '["code"]'::jsonb, NULL, 4),
    ('2024-08-16 21:59:15', '2024-08-16 21:59:34', 17, 1, 1, '', 0, 2, 'bpm_task_timeout', '【工作流】任务审批超时', '您收到了一条超时的待办任务：{processInstanceName}-{taskName}，处理链接：{detailUrl}', '["processInstanceName","taskName","detailUrl"]'::jsonb, 'X', 4),
    ('2025-03-16 14:19:34', '2025-03-16 14:19:45', 18, 1, 1, '', 0, 1, 'admin-reset-password', '后台用户 - 忘记密码', '您的验证码{code}，该验证码 5 分钟内有效，请勿泄漏于他人！', '["code"]'::jsonb, NULL, 4),
    ('2025-04-08 09:36:03', '2025-04-08 09:36:17', 19, 1, 1, '', 0, 1, 'admin-sms-login', '后台用户短信登录', '您的验证码是{code}', '["code"]'::jsonb, '4372216', 4)
ON CONFLICT DO NOTHING;
