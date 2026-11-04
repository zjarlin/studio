# 管理员账号契约使用指南

- 在宿主 `module.yaml` 依赖 `//studio/lib/common/security/security-api`。此 JVM 模块没有数据库、Web、DI 或密码库依赖；不要向公共接口泄漏这些实现类型。
- 使用 `site.addzero.security.administration.AdministratorAccountManager`，按当前认证实现选择匹配的 `providerId`，不要绕过数据库认证改环境密码。
- 最小用法（在挂起函数中）：`manager.update(AdministratorAccountChange(username = "operator", password = newPassword))`。`read()` 返回安全视图，`password = null` 或空串保留原密码；非空密码保留原始空格。
- 宿主必须在调用前校验管理员身份。数据库实现应原子更新账号；配置实现应使用成熟 BCrypt 库生成摘要，说明环境变量优先和重启生效边界。
- 账号视图禁止包含密码或摘要。不要为修改命令生成包含密码的 `toString`、日志或持久化明文。
- 数据库实现位于 `../../system/user/src/main/kotlin/site/addzero/biz/system/user/administrator/`；配置实现位于 `../../studio/impl-studio-ktor/src/main/kotlin/site/addzero/starter/studio/administrator/`。
- 在包含 `studio/`（入口 `./studio/kotlin`）的宿主仓库根目录执行 `./studio/kotlin test -m security-api` 验证模型边界；修改实现时另执行对应模块测试及真实登录验证。需要 JDK 21，无额外运行依赖。
