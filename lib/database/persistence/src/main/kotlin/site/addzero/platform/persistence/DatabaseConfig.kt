package site.addzero.platform.persistence

data class DatabaseConfig(
    val jdbcUrl: String,
    val username: String,
    val password: String,
    val driverClassName: String,
    val maximumPoolSize: Int = DEFAULT_MAXIMUM_POOL_SIZE,
    val migrationsEnabled: Boolean = true,
    val migrationValidateOnMigrate: Boolean = true,
    val migrationIgnoreMissing: Boolean = false,
    val migrationOutOfOrder: Boolean = false,
    val migrationLocations: List<String> = if (jdbcUrl.startsWith("jdbc:sqlite:")) {
        listOf("classpath:db/migration-sqlite")
    } else {
        listOf("classpath:db/migration")
    },
    val minimumIdle: Int = minOf(DEFAULT_MINIMUM_IDLE, maximumPoolSize),
    val schema: String = DEFAULT_SCHEMA,
) {
    init {
        require(migrationLocations.isNotEmpty() && migrationLocations.all(String::isNotBlank)) {
            "数据库迁移 migrationLocations 不能为空"
        }
        require(maximumPoolSize > 0) {
            "数据库连接池 maximumPoolSize 必须大于 0"
        }
        require(minimumIdle in 0..maximumPoolSize) {
            "数据库连接池 minimumIdle 必须在 0 到 maximumPoolSize 之间"
        }
    }

    companion object {
        const val DEFAULT_MAXIMUM_POOL_SIZE = 20
        const val DEFAULT_MINIMUM_IDLE = 2
        const val DEFAULT_SCHEMA = "public"
    }
}
