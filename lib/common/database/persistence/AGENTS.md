# 数据持久化模块

本模块提供通用数据库配置、HikariCP 连接池、Flyway 迁移、Jimmer SQL Client、事务和单实例任务锁（`DatabaseLock`，PostgreSQL 用 advisory lock，SQLite 单实例用进程内锁）；
不包含宿主业务表或具体连接地址。仓库依赖入口为 `lib/common/database/persistence/module.yaml`。

真实依赖由模块声明的 HikariCP、Flyway、PostgreSQL/MySQL/SQLite 驱动和 `lib/common/core/platform-core` 提供；
Jimmer 与 Kotlin 测试配置来自 `build-config/persistence.module-template.yaml`。

## 公共 API

```kotlin
val config = DatabaseConfig(
    jdbcUrl = jdbcUrl,
    username = username,
    password = password,
    driverClassName = "org.postgresql.Driver",
    schema = "application-name",
)
DatabaseRuntime.createDataSource(config).use { dataSource ->
    DatabaseRuntime.migrate(dataSource, config)
}
```

`DatabaseRuntime` 负责创建连接池、执行迁移和创建 Jimmer 客户端。业务服务优先注入已有 `Transaction`
和 SQL Client，不重复管理连接池。PostgreSQL 的 `schema` 默认 `public`，同时用于连接和 Flyway；
传入原始标识符，由驱动与 Flyway 引用，禁止自行拼接生产 SQL 设置搜索路径。MySQL 与 SQLite 不应用该属性；
SQLite 用 `SQLiteDialect`，schema 分支按 `jdbc:postgresql:` 判定，避免给无 schema 概念的库设置搜索路径。

SQLite 默认迁移目录为 `classpath:db/migration-sqlite`，缺失时报错；不要复用 PostgreSQL 迁移或关闭迁移绕过失败。
每个连接启用外键约束和 5000ms 忙等待。进程内任务锁不提供文件级或跨进程互斥，宿主负责限制单实例。

`migrationIgnoreMissing = true` 只在需要兼容「已应用但当前制品不再携带」的历史时开启；实现会同时下发
`*:future` 与 `*:missing`。Flyway 13 的 `ignoreMigrationPatterns` 覆盖默认值（默认仅 `*:future`），
只传 `*:missing` 会使数据库领先于制品时校验失败，这正是 2026-11-07 线上 502 的成因。不要放宽到 `*:*`，
那会连已被改动迁移的 checksum 冲突一起放过。

## 生命周期与错误

宿主负责配置 JDBC URL、凭据、schema 权限、迁移资源和连接池生命周期；连接池结束使用后必须关闭。
配置错误、连接错误、Flyway 错误向上传播，不关闭校验或吞掉迁移失败。Ktor 宿主复用相邻
`impl-database-ktor` 的启动与停止管理。

## 验证

在包含 `studio/`（入口 `./studio/kotlin`）的宿主仓库根执行 `./studio/kotlin test -m persistence`。
`SQLiteRuntimeTest` 使用临时文件库自包含运行，无需外部数据库。
包含保留已有行的版本化加列升级，以及后续 SQL 失败时同一迁移内 DDL 的事务回滚；
该测试不代表任意表重建或历史生产库升级已经验证。
`DatabaseRuntimeTest` 的真实 PostgreSQL 回归需要专用空测试数据库：

- `PERSISTENCE_TEST_DB_JDBC_URL`
- `PERSISTENCE_TEST_DB_USERNAME`
- `PERSISTENCE_TEST_DB_PASSWORD`

不要设置为业务数据库。测试在 `public` 创建对照表，并在临时 schema 执行 Flyway 和应用读写；
最终清理测试表与临时 schema。未提供上述参数时集成用例跳过，不能据此声称已验证真实数据库隔离。
