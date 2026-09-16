# Studio 宿主适配使用指南

- 宿主依赖 `//studio/lib/studio/impl-studio-ktor`，通过现有 Starter 装配，配置见 [README.md](README.md)。不得在 Studio 层依赖系统用户表或手写其账号 SQL。
- 管理员账号使用 `//studio/lib/security/security-api` 的 `AdministratorAccountManager`。按 `resolveUserAuthenticator` 的实际选择装配对应实现；`EXTERNAL_JWT` 不开放本地账号编辑。
- 数据库 provider 的实现由宿主依赖模块通过 DI 贡献，返回值不得包含密码或摘要。当前内置实现由系统用户模块提供。
- 环境 provider 使用 `administrator/ConfigurationAdministratorAccount` 复用 BCrypt 写摘要；只能修改当前环境的源码配置，环境变量优先且重启生效。不要通过普通 `application-config` 端点传管理员键。
- `GET /console/api/administrator` 读取安全视图，`PUT` 使用 `{ "username": "operator", "password": "新的密码" }`；省略密码保持原值。身份授权使用 `StudioHostAccessPolicy`，遵守开发和生产环境的已有边界。
- 在包含 `studio/` 与 `./kotlin` 的宿主仓库根目录执行 `./kotlin test -m impl-studio-ktor`。需要 JDK 21；数据库集成测试另需 `CODE_STUDIO_TEST_DB_JDBC_URL/USERNAME/PASSWORD` 指向隔离测试库。
- 修改共享传输模型或端点后，通过 `client-contract` 生成 OpenAPI，再使用 `studio/packages/console-ui` 的 `pnpm generate:api` 生成客户端；禁止手改客户端或 OpenAPI 产物。实际命令见 `studio/apps/client-contract/AGENTS.md`。
