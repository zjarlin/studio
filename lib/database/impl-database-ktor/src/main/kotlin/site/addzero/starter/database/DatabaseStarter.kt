package site.addzero.starter.database

import com.zaxxer.hikari.HikariDataSource
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStopped
import io.ktor.server.config.ApplicationConfig
import org.babyfish.jimmer.sql.DraftInterceptor
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.di.TransientResolverProvider
import org.babyfish.jimmer.sql.transaction.TxConnectionManager
import org.flywaydb.core.api.FlywayException
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.ktor.ext.getKoin
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseLock
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.platform.persistence.InProcessDatabaseLock
import site.addzero.platform.persistence.PostgresAdvisoryLock
import site.addzero.platform.persistence.Transaction
import site.addzero.starter.AppStarter
import java.sql.SQLException

@Module
@Configuration
@ComponentScan("site.addzero.starter.database")
class DatabaseStarterKoinModule {
    @Single
    fun databaseConfig(config: DatabaseConfigSpi): DatabaseConfig = requireNotNull(config.database) {
        "已启用数据库能力，但配置 ${config.configurationPath} 中缺少 jdbcUrl、username 或 password"
    }

    @Single
    fun dataSource(config: DatabaseConfig): HikariDataSource = try {
        DatabaseRuntime.createDataSource(config).also { dataSource ->
            try {
                if (config.migrationsEnabled) {
                    DatabaseRuntime.migrate(dataSource, config)
                }
            } catch (error: RuntimeException) {
                dataSource.close()
                throw error
            }
        }
    } catch (error: RuntimeException) {
        throw IllegalStateException(readableDatabaseStartupMessage(config, error), error)
    }

    @Single
    fun postgresAdvisoryLock(dataSource: HikariDataSource): PostgresAdvisoryLock =
        PostgresAdvisoryLock(dataSource)

    /**
     * PostgreSQL 用 advisory lock 跨进程互斥，SQLite 桌面单实例使用进程内锁。
     *
     * 调用方注入 [DatabaseLock]；只有确实需要 PG 专用语义时才直接依赖 [PostgresAdvisoryLock]。
     */
    @Single
    fun databaseLock(config: DatabaseConfig, postgresAdvisoryLock: PostgresAdvisoryLock): DatabaseLock =
        when {
            config.jdbcUrl.startsWith("jdbc:postgresql:") -> postgresAdvisoryLock
            config.jdbcUrl.startsWith("jdbc:sqlite:") -> InProcessDatabaseLock()
            else -> error("当前数据库未提供任务互斥锁实现，请由宿主注册 DatabaseLock")
        }

    @Single
    fun connectionManager(dataSource: HikariDataSource): TxConnectionManager =
        DatabaseRuntime.createConnectionManager(dataSource)

    @Single
    fun transientResolverProvider(): TransientResolverProvider = KoinTransientResolverProvider()

    @Single
    fun sqlClient(
        connectionManager: TxConnectionManager,
        config: DatabaseConfig,
        callContextProvider: CallContextProvider,
        transientResolverProvider: TransientResolverProvider,
        draftInterceptors: List<DraftInterceptor<*, *>>,
    ): KSqlClient = DatabaseRuntime.createSqlClient(
        connectionManager = connectionManager,
        config = config,
        callContextProvider = callContextProvider,
        transientResolverProvider = transientResolverProvider,
        draftInterceptors = draftInterceptors,
    )

    @Single
    fun transaction(connectionManager: TxConnectionManager): Transaction =
        Transaction(connectionManager)
}

/** 数据库 starter 配置 SPI。 */
interface DatabaseConfigSpi {
    /** 当前宿主选择的数据库配置路径。 */
    val configurationPath: String

    val database: DatabaseConfig?

    val enabled: Boolean
        get() = database != null
}

@Single
class ApplicationConfigDatabaseConfigSpi(
    private val config: ApplicationConfig,
) : DatabaseConfigSpi {
    override val configurationPath: String = config.databaseConfigPath()

    override val database: DatabaseConfig?
        get() = config.valueOrNull(path("jdbcUrl"))?.let { jdbcUrl ->
            val maximumPoolSize = config.valueOrNull(path("maximumPoolSize"))
                ?.toInt()
                ?: DatabaseConfig.DEFAULT_MAXIMUM_POOL_SIZE
            val minimumIdle = config.valueOrNull(path("minimumIdle"))
                ?.toInt()
                ?: minOf(DatabaseConfig.DEFAULT_MINIMUM_IDLE, maximumPoolSize)

            // SQLite 单文件库没有账号体系，允许用户名/密码为空；其它数据库仍要求显式配置。
            val credentialsOptional = jdbcUrl.startsWith("jdbc:sqlite:")
            DatabaseConfig(
                jdbcUrl = jdbcUrl,
                username = config.credential(path("username"), optional = credentialsOptional),
                password = config.credential(path("password"), optional = credentialsOptional),
                driverClassName = config.valueOrNull(path("driver")) ?: jdbcUrl.defaultDriverClassName(),
                maximumPoolSize = maximumPoolSize,
                minimumIdle = minimumIdle,
                schema = config.valueOrNull(path("schema")) ?: DatabaseConfig.DEFAULT_SCHEMA,
                migrationsEnabled = config.boolean(path("migrationsEnabled"), true),
                migrationValidateOnMigrate = config.boolean(path("migrationValidateOnMigrate"), true),
                migrationIgnoreMissing = config.boolean(path("migrationIgnoreMissing"), false),
                migrationOutOfOrder = config.boolean(path("migrationOutOfOrder"), false),
                migrationLocations = config.propertyOrNull(path("migrationLocations"))?.getList()
                    ?: if (credentialsOptional) listOf("classpath:db/migration-sqlite") else listOf("classpath:db/migration"),
            )
        }

    private fun path(property: String): String = "$configurationPath.$property"

    private fun ApplicationConfig.required(path: String): String =
        valueOrNull(path) ?: throw IllegalStateException("配置 $path 不能为空")

    private fun ApplicationConfig.credential(path: String, optional: Boolean): String =
        if (optional) propertyOrNull(path)?.getString().orEmpty() else required(path)

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)

    private fun ApplicationConfig.boolean(path: String, defaultValue: Boolean): Boolean {
        val value = valueOrNull(path) ?: return defaultValue
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }

    private fun String.defaultDriverClassName(): String = when {
        startsWith("jdbc:postgresql:") -> "org.postgresql.Driver"
        startsWith("jdbc:mysql:") -> "com.mysql.cj.jdbc.Driver"
        startsWith("jdbc:sqlite:") -> "org.sqlite.JDBC"
        else -> throw IllegalArgumentException("不支持的数据源协议: $this")
    }
}

@Named("databaseStarter")
@Single
class DatabaseStarter(
    private val config: DatabaseConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 10

    override val enabled: Boolean
        get() = config.enabled

    override fun install(target: Application) {
        target.monitor.subscribe(ApplicationStopped) {
            target.getKoin().getOrNull<HikariDataSource>()?.close()
        }
    }
}

private fun readableDatabaseStartupMessage(config: DatabaseConfig, error: RuntimeException): String {
    var current: Throwable? = error
    while (current != null) {
        if (current is FlywayException) {
            val reason = current.message
                ?.lineSequence()
                ?.firstOrNull(String::isNotBlank)
                ?.trim()
                .orEmpty()
            return buildString {
                append("数据库迁移失败，请检查 flyway_schema_history 与当前迁移脚本")
                if (reason.isNotEmpty()) append(": $reason")
            }
        }
        if (current is SQLException) {
            return when (current.sqlState) {
                "3D000" -> "PostgreSQL 数据库不存在，请检查数据源地址: ${config.jdbcUrl}"
                "28P01" -> "PostgreSQL 认证失败，请检查数据源账号和密码: ${config.jdbcUrl}"
                "08001", "08006" -> "PostgreSQL 连接失败，请检查数据源地址: ${config.jdbcUrl}"
                else -> "数据库连接失败，SQLState=${current.sqlState ?: "unknown"}，请检查数据源地址: ${config.jdbcUrl}"
            }
        }
        current = current.cause
    }
    return "数据库连接失败，请检查数据源配置: ${config.jdbcUrl}"
}
