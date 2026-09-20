# {{APPLICATION_ID}}

此应用使用现有 Ktor、Koin 和 starter 装配。`DatabaseStarter` 执行应用及用户库的 `classpath:db/migration` 迁移；登录复用用户库的 `/admin-api/system/auth/login`，不包含独立认证服务。

运行前设置 `DB_JDBC_URL`、`DB_USERNAME`、`DB_PASSWORD` 和至少 32 字符的 `JWT_SECRET`，然后从工作区根目录执行 `./kotlin run -m {{MODULE_NAME}}`。这些环境变量用于运行时；`.code-studio/local.yaml` 仍是元数据工具的数据源配置，不会自动注入运行时。

默认监听 `127.0.0.1:48080`；可通过 `HOST`、`PORT` 和 `API_PREFIX` 调整。`KTOR_ENV` 支持 `dev`、`prod`，两种环境均启用访问令牌和接口权限校验，默认关闭验证码。

初始化管理员的迁移面向新数据库，位于历史用户种子之前。已有数据库不会被自动重置；不要修改已执行的迁移或为初始化账号自动开启乱序迁移。用户库仍含历史示例用户数据，应在正式上线前通过独立、可审查的迁移进行治理。

开发环境通过现有 `StudioStarter` 启用元数据能力，生产环境默认关闭，可用 `STUDIO_ENABLED` 调整。功能代码放在伴生库；应用入口仅负责宿主配置和 starter 生命周期。
