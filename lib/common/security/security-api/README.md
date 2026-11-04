# 管理员账号契约

仓库依赖：`//studio/lib/common/security/security-api`。Agent 接入与维护指南：[AGENTS.md](AGENTS.md)。

`AdministratorAccountManager.read/update` 统一表达管理员账号读取与修改；结果只包含用户名、密码是否已配置、认证来源和生效方式，不包含凭据。实现由当前认证 provider 提供，宿主负责授权。
