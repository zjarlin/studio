INSERT INTO "infra_config" ("create_time", "update_time", "id", "updater", "creator", "remark", "category", "type", "name", "config_key", "value", "visible") VALUES
    ('2021-01-05 17:03:48', '2024-07-20 17:22:47', 2, 1, 1, '初始化密码 123456', 'biz', 1, '用户管理-账号初始密码', 'system.user.init-password', '123456', FALSE),
    ('2023-04-07 13:41:16', '2023-04-07 14:33:38', 7, 1, 1, '', 'url', 2, 'MySQL 监控的地址', 'url.druid', '', TRUE),
    ('2023-04-07 13:41:16', '2023-04-07 14:57:03', 8, 1, 1, '', 'url', 2, 'SkyWalking 监控的地址', 'url.skywalking', '', TRUE),
    ('2023-04-07 13:41:16', '2023-04-07 14:52:07', 9, 1, 1, '', 'url', 2, 'Spring Boot Admin 监控的地址', 'url.spring-boot-admin', '', TRUE),
    ('2023-04-07 13:41:16', '2023-04-07 14:59:00', 10, 1, 1, '', 'url', 2, 'Swagger 接口文档的地址', 'url.swagger', '', TRUE),
    ('2023-06-03 19:16:27', '2023-06-03 19:16:27', 11, 1, 1, '腾讯地图 key', 'ui', 2, '腾讯地图 key', 'tencent.lbs.key', 'TVDBZ-TDILD-4ON4B-PFDZA-RNLKH-VVF6E', TRUE),
    ('2023-12-03 09:55:16', '2025-04-06 21:00:09', 12, 1, 1, 'test6', 'test2', 2, 'test3', 'test4', 'test5', TRUE),
    ('2025-04-26 17:23:41', '2025-04-26 17:23:41', 13, 1, 1, '', '用户管理-账号初始密码', 2, '用户管理-注册开关', 'system.user.register-enabled', 'true', FALSE)
ON CONFLICT DO NOTHING;
