INSERT INTO "system_mail_account" ("create_time", "update_time", "id", "updater", "creator", "mail", "username", "password", "host", "port", "ssl_enable", "starttls_enable") VALUES
    ('2023-01-25 17:39:52', '2025-04-04 16:34:40', 1, 1, 1, '7684413@qq.com', '7684413@qq.com', '1234576', '127.0.0.1', 8080, FALSE, FALSE),
    ('2023-01-26 01:26:03', '2025-07-26 21:57:55', 2, 1, 1, 'ydym_test@163.com', 'ydym_test@163.com', 'WBZTEINMIFVRYSOE', 'smtp.163.com', 465, TRUE, FALSE),
    ('2023-01-27 15:06:38', '2023-01-27 07:08:36', 3, 1, 1, '76854114@qq.com', '3335', '11234', 'yunai1.cn', 466, FALSE, FALSE),
    ('2023-04-12 23:05:06', '2023-04-12 15:05:11', 4, 1, 1, '7685413x@qq.com', '2', '3', '4', 5, TRUE, FALSE)
ON CONFLICT DO NOTHING;

INSERT INTO "system_mail_template" ("create_time", "update_time", "id", "updater", "creator", "remark", "status", "name", "code", "account_id", "nickname", "title", "content", "params") VALUES
    ('2021-10-11 08:10:00', '2023-12-02 19:51:14', 13, 1, 1, '3', 0, '后台用户短信登录', 'admin-sms-login', 1, '奥特曼', '你猜我猜', '<p>您的验证码是{code}，名字是{name}</p>', '["code","name"]'::jsonb),
    ('2023-01-26 01:27:40', '2025-07-26 21:48:45', 14, 1, 1, NULL, 0, '测试模版', 'test_01', 2, '芋艿', '一个标题', '<p>你是 {key01} 吗？</p><p><br></p><p>是的话，赶紧 {key02} 一下！</p>', '["key01","key02"]'::jsonb),
    ('2023-01-27 15:50:35', '2025-07-26 21:47:49', 15, 1, 1, '80', 1, '3', '2', 2, '7', '4', '<p>45</p>', '[]'::jsonb)
ON CONFLICT DO NOTHING;
