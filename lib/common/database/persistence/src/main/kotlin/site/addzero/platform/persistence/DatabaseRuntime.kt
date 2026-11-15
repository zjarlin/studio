package site.addzero.platform.persistence

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import org.babyfish.jimmer.sql.DraftInterceptor
import org.babyfish.jimmer.sql.dialect.MySqlDialect
import org.babyfish.jimmer.sql.dialect.PostgresDialect
import org.babyfish.jimmer.sql.dialect.SQLiteDialect
import org.babyfish.jimmer.sql.di.TransientResolverProvider
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.newKSqlClient
import org.babyfish.jimmer.sql.runtime.ConnectionManager
import org.babyfish.jimmer.sql.transaction.TxConnectionManager
import org.flywaydb.core.Flyway
import site.addzero.platform.core.CallContextProvider

object DatabaseRuntime {
    /**
     * 兼容「已应用但当前制品不再携带」的迁移时使用的忽略规则。
     * 必须包含 Flyway 13 的默认 `*:future`，否则显式配置会覆盖默认值并让更新版本的历史行变成校验错误。
     */
    internal val IGNORE_MISSING_MIGRATION_PATTERNS = arrayOf("*:future", "*:missing")

    fun createDataSource(config: DatabaseConfig): HikariDataSource {
        val hikariConfig = HikariConfig()
        hikariConfig.jdbcUrl = config.jdbcUrl
        hikariConfig.username = config.username
        hikariConfig.password = config.password
        hikariConfig.driverClassName = config.driverClassName
        hikariConfig.maximumPoolSize = config.maximumPoolSize
        hikariConfig.minimumIdle = config.minimumIdle
        hikariConfig.poolName = "application"
        if (config.jdbcUrl.startsWith("jdbc:sqlite:")) {
            hikariConfig.addDataSourceProperty("foreign_keys", "true")
            hikariConfig.addDataSourceProperty("busy_timeout", "5000")
        }
        // 仅 PostgreSQL 使用 schema 作为连接搜索路径；SQLite 无 schema 概念，设置会触发连接失败。
        if (config.jdbcUrl.isPostgres()) {
            hikariConfig.schema = config.schema
        }
        return HikariDataSource(hikariConfig)
    }

    fun migrate(dataSource: HikariDataSource, config: DatabaseConfig) {
        // 图元和脚本的编译产物会原样包含 JavaScript 模板字符串，迁移不能把它们当作 Flyway 变量替换。
        val configuration = Flyway.configure()
            .dataSource(dataSource)
            .locations(*config.migrationLocations.toTypedArray())
            .placeholderReplacement(false)
            .validateOnMigrate(config.migrationValidateOnMigrate)
            .outOfOrder(config.migrationOutOfOrder)
        if (config.jdbcUrl.isPostgres()) {
            configuration.defaultSchema(config.schema)
        }
        if (config.jdbcUrl.startsWith("jdbc:sqlite:")) {
            configuration.failOnMissingLocations(true)
        }
        if (config.migrationIgnoreMissing) {
            // Flyway 13 用 ignoreMigrationPatterns 覆盖默认值（默认仅 [*:future]），显式只传 "*:missing"
            // 会把默认的 future 容忍度丢掉：数据库比本地制品更新时反而校验失败。
            // 因此开启该开关时同时保留 future，两类历史都容忍，checksum 冲突仍然拦截。
            configuration.ignoreMigrationPatterns(*IGNORE_MISSING_MIGRATION_PATTERNS)
        }
        val flyway = configuration.load()
        flyway.migrate()
    }

    fun createConnectionManager(dataSource: HikariDataSource): TxConnectionManager =
        ConnectionManager.simpleConnectionManager(dataSource)

    fun createSqlClient(
        connectionManager: TxConnectionManager,
        config: DatabaseConfig,
        callContextProvider: CallContextProvider,
        transientResolverProvider: TransientResolverProvider? = null,
        draftInterceptors: Collection<DraftInterceptor<*, *>> = emptyList(),
    ): KSqlClient {
        return newKSqlClient {
            setConnectionManager(connectionManager)
            setDialect(resolveDialect(config.jdbcUrl))
            addFilters(TenantFilter(callContextProvider))
            addDraftInterceptors(draftInterceptors)
            transientResolverProvider?.let(::setTransientResolverProvider)
        }
    }

    private fun resolveDialect(jdbcUrl: String) = when {
        jdbcUrl.isPostgres() -> PostgresDialect()
        jdbcUrl.startsWith("jdbc:mysql:") -> MySqlDialect()
        jdbcUrl.startsWith("jdbc:sqlite:") -> SQLiteDialect()
        else -> throw IllegalArgumentException("不支持的数据源协议: $jdbcUrl")
    }

    private fun String.isPostgres(): Boolean = startsWith("jdbc:postgresql:")
}
