package site.addzero.platform.persistence

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import org.babyfish.jimmer.sql.DraftInterceptor
import org.babyfish.jimmer.sql.dialect.MySqlDialect
import org.babyfish.jimmer.sql.dialect.PostgresDialect
import org.babyfish.jimmer.sql.di.TransientResolverProvider
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.newKSqlClient
import org.babyfish.jimmer.sql.runtime.ConnectionManager
import org.babyfish.jimmer.sql.transaction.TxConnectionManager
import org.flywaydb.core.Flyway
import site.addzero.platform.core.CallContextProvider

object DatabaseRuntime {
    fun createDataSource(config: DatabaseConfig): HikariDataSource {
        val hikariConfig = HikariConfig()
        hikariConfig.jdbcUrl = config.jdbcUrl
        hikariConfig.username = config.username
        hikariConfig.password = config.password
        hikariConfig.driverClassName = config.driverClassName
        hikariConfig.maximumPoolSize = config.maximumPoolSize
        hikariConfig.minimumIdle = config.minimumIdle
        hikariConfig.poolName = "application"
        if (config.jdbcUrl.startsWith("jdbc:postgresql:")) {
            hikariConfig.schema = config.schema
        }
        return HikariDataSource(hikariConfig)
    }

    fun migrate(dataSource: HikariDataSource, config: DatabaseConfig) {
        val configuration = Flyway.configure()
            .dataSource(dataSource)
            .locations(*config.migrationLocations.toTypedArray())
            .validateOnMigrate(config.migrationValidateOnMigrate)
            .outOfOrder(config.migrationOutOfOrder)
        if (config.jdbcUrl.startsWith("jdbc:postgresql:")) {
            configuration.defaultSchema(config.schema)
        }
        if (config.migrationIgnoreMissing) {
            configuration.ignoreMigrationPatterns("*:missing")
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
        jdbcUrl.startsWith("jdbc:postgresql:") -> PostgresDialect()
        jdbcUrl.startsWith("jdbc:mysql:") -> MySqlDialect()
        else -> throw IllegalArgumentException("不支持的数据源协议: $jdbcUrl")
    }
}
