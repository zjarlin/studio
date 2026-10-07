-- 历史种子把管理员头像写成 http://test.yudao.iocoder.cn/20250921/avatar_1758423875594.png，
-- 该主机只提供 http，且证书主体为 www.cloudcdn.site、已于 2026-09-19 过期。
-- HTTPS 部署下浏览器会把 http 子资源升级为 https 再请求，最终以 ERR_CERT_AUTHORITY_INVALID
-- 失败：顶栏头像变成坏图，控制台出现 Mixed Content 与证书告警。
-- 这里清空 HTTPS 页面无法加载的 http 绝对地址（相对路径与 https 地址保留），
-- 前端会回退到内置图标，用户可重新上传头像；迁移可重复执行。
UPDATE "system_users"
SET "avatar" = NULL,
    "update_time" = CURRENT_TIMESTAMP
WHERE "avatar" ~* '^[[:space:]]*http://';
