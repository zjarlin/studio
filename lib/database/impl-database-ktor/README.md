# starter-database

Ktor 数据库 starter，负责从 `ApplicationConfig` 映射数据源配置，并向 Koin 暴露 Hikari、Jimmer、事务与 PostgreSQL 锁能力。

Maven 坐标：`site.addzero:starter-database`

使用和维护入口见 [AGENTS.md](AGENTS.md)。

连接池的 `maximumPoolSize` 默认值为 `20`，`minimumIdle` 默认值为 `2`。前者限制峰值连接数，
后者限制常驻空闲连接数，且必须处于 `0..maximumPoolSize` 范围内。

宿主通过 Ktor 配置 `app.databaseConfig.path` 选择数据库配置根路径。普通应用使用
默认读取宿主应用的 `app.database`，因此应用运行时、Studio 元数据和依赖迁移共享同一个数据库连接。需要独立数据源的特殊宿主仍可通过 `app.databaseConfig.path` 显式切换命名空间。

`migrationOutOfOrder` 默认关闭；已有环境需要补执行低版本纠错迁移时，由宿主显式开启。

`app.database.schema` 默认是 `public`，在 PostgreSQL 中统一用于连接默认 schema 与 Flyway 迁移。
schema 可以使用带连字符的应用名，例如 `application-name`，配置值无需 SQL 引号。选择其他配置根路径时，
同样从其下的 `schema` 属性读取。MySQL 仍使用 JDBC URL 中的数据库。
