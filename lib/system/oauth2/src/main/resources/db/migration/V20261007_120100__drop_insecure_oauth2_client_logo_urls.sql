-- 历史种子把 OAuth2 应用图标写成 http://test.yudao.iocoder.cn/...，该主机只提供 http 且证书无效。
-- HTTPS 部署下浏览器会把 http 子资源升级为 https 再请求，最终以 ERR_CERT_AUTHORITY_INVALID 失败，
-- 「应用管理」列表出现坏图。logo 列非空，这里清空为无图标（相对路径与 https 地址保留），
-- 管理员可在页面上重新上传图标；迁移可重复执行。
UPDATE "system_oauth2_client"
SET "logo" = '',
    "update_time" = CURRENT_TIMESTAMP
WHERE "logo" ~* '^[[:space:]]*http://';
