# Cache Starter

Maven 坐标：`site.addzero:starter-cache`

该模块提供 PostgreSQL 键值缓存实现、Koin 自动装配、Flyway 表结构资源和过期缓存清理任务。
宿主提供数据库配置后，starter 会复用 `starter-database` 暴露的数据源。
