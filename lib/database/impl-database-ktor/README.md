# starter-database

Ktor 数据库 starter，负责从 `ApplicationConfig` 映射数据源配置，并向 Koin 暴露 Hikari、Jimmer、事务与 PostgreSQL 锁能力。

Maven 坐标：`site.addzero:starter-database`

连接池的 `maximumPoolSize` 默认值为 `20`，`minimumIdle` 默认值为 `2`。前者限制峰值连接数，
后者限制常驻空闲连接数，且必须处于 `0..maximumPoolSize` 范围内。

宿主通过 Ktor 配置 `app.databaseConfig.path` 选择数据库配置根路径。普通应用使用
`app.database`；Studio 等控制面宿主可以显式选择独立命名空间，不与被组装应用的数据源复用。

`migrationOutOfOrder` 默认关闭；已有环境需要补执行低版本纠错迁移时，由宿主显式开启。
