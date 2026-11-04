# Ktor 数据库启动模块

本模块把宿主 Ktor `ApplicationConfig` 映射为 `DatabaseConfig`，使用 Koin 注册 HikariCP、Flyway、
Jimmer SQL Client、事务和单实例任务锁。仓库依赖入口为 `lib/common/database/impl-database-ktor/module.yaml`，
真实依赖是相邻 `persistence`、`lib/common/core/impl-application-ktor`、`lib/common/web/web-runtime` 与 Koin Ktor。

## 配置与公共 API

默认通过 `ApplicationConfigDatabaseConfigSpi` 读取 `app.database`：

```yaml
app:
  database:
    jdbcUrl: "$DB_JDBC_URL"
    username: "$DB_USERNAME"
    password: "$DB_PASSWORD"
    schema: "$DB_SCHEMA:public"
```

宿主可通过 `app.databaseConfig.path` 切换配置根路径，或实现 `DatabaseConfigSpi`。
`DatabaseStarterKoinModule` 提供类型化的 `DatabaseConfig` 与数据库服务；业务模块直接注入这些服务，
不添加第二套连接池。PostgreSQL 的 schema 同时决定连接搜索路径与 Flyway 默认 schema；
带连字符的标识符直接配置为原值，不添加 SQL 引号。MySQL 使用 JDBC URL 中的数据库；
SQLite 由 `jdbc:sqlite:` 识别，驱动类为 `org.sqlite.JDBC`，不支持用户名/密码与 schema。

`app.database.migrationLocations` 接受字符串列表。SQLite 默认 `classpath:db/migration-sqlite`，
其他数据库保留 `classpath:db/migration`；专用目录缺失会阻止 SQLite 启动。
`DatabaseLock` 只自动选择 PostgreSQL 跨进程锁或 SQLite 单进程锁，其他协议需由宿主提供实现。

## 生命周期与错误

`DatabaseStarter` 随 Ktor 应用启动，应用停止时关闭连接池；迁移失败立即关闭已创建的连接池并传播
带原始 cause 的启动错误。宿主负责数据库权限、迁移资源和凭据；不可通过吞错或关闭校验绕过失败。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主根目录执行 `./studio/kotlin test -m impl-database-ktor`。
`DatabaseConfigSpiTest` 覆盖默认配置、显式 schema 和自定义配置根路径。
真实 PostgreSQL schema 隔离验证复用 [persistence/AGENTS.md](../persistence/AGENTS.md) 的测试入口。
