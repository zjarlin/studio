# 数据库管理员账号

通过中立 `AdministratorAccountManager` 接口管理 `app.admin.userId`（默认 1）指定的启用超级管理员，按需校验 `app.admin.tenantId`。仅更新用户名与显式提供的新密码，保留角色、菜单、租户及其他用户资料；复用现有密码哈希器和事务。数据库认证立即使用更新值，不向环境配置写入密码。
