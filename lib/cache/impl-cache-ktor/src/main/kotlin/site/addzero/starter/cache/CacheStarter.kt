package site.addzero.starter.cache

import com.zaxxer.hikari.HikariDataSource
import io.ktor.server.application.Application
import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.ktor.ext.getKoin
import site.addzero.platform.cache.KeyValueCacheStore
import site.addzero.platform.core.ScheduledJob
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseConfigSpi
import site.addzero.starter.database.DatabaseStarter

@Module
@Configuration
@ComponentScan("site.addzero.starter.cache")
class CacheStarterKoinModule {
    @Single
    fun cacheStore(dataSource: HikariDataSource, config: DatabaseConfig): KeyValueCacheStore = when {
        config.jdbcUrl.startsWith("jdbc:postgresql:") -> PostgresCacheStore(dataSource)
        config.jdbcUrl.startsWith("jdbc:sqlite:") -> SqliteCacheStore(dataSource)
        else -> error("当前数据库未提供 KeyValueCacheStore 实现")
    }
}

/** 缓存 starter 配置 SPI。 */
interface CacheConfigSpi {
    val enabled: Boolean
    val cleanupSchedule: String
}

/** 从宿主 Ktor 配置映射缓存 starter 配置。 */
@Single
class ApplicationConfigCacheConfigSpi(
    private val config: ApplicationConfig,
    private val databaseConfig: DatabaseConfigSpi,
) : CacheConfigSpi {
    override val enabled: Boolean
        get() = databaseConfig.enabled

    override val cleanupSchedule: String
        get() = config.valueOrNull("app.cache.cleanupSchedule") ?: DEFAULT_CACHE_CLEANUP_SCHEDULE

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)
}

/** 初始化缓存存储并向业务模块暴露统一缓存契约。 */
@Named("cacheStarter")
@Single
class CacheStarter(
    private val config: CacheConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 15

    override val dependsOn = setOf(DatabaseStarter::class)

    override val enabled: Boolean
        get() = config.enabled

    override fun install(target: Application) {
        target.getKoin().get<KeyValueCacheStore>()
    }
}

/** 按配置周期删除当前数据库中已过期的缓存记录。 */
@Named("postgresCacheCleanupScheduledJob")
@Single
class PostgresCacheCleanupScheduledJob(
    private val cacheStore: KeyValueCacheStore,
    config: CacheConfigSpi,
) : ScheduledJob {
    override val schedule: String = config.cleanupSchedule

    override suspend fun execute() {
        cacheStore.deleteExpired()
    }
}

private const val DEFAULT_CACHE_CLEANUP_SCHEDULE = "0 15 * * * 480o"
