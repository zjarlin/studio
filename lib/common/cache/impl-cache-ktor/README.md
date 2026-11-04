# Cache Starter

Maven 坐标：`site.addzero:starter-cache`

该模块提供 PostgreSQL、SQLite 键值缓存实现、Koin 自动装配、Flyway 表结构资源和过期缓存清理任务。
宿主提供数据库配置后，starter 会复用 `starter-database` 暴露的数据源。

Koin 根据 JDBC 协议选择实现；SQLite 使用 `db/migration-sqlite` 下的独立迁移，
过期时间存储为 Unix 秒。计数使用写事务保证原子性，拒绝非整数及 Long 溢出，保留原有 TTL。
其他数据库须由宿主提供实现，不能回退到 PostgreSQL SQL。
