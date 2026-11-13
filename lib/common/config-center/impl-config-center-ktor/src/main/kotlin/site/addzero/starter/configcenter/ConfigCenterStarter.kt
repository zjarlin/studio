package site.addzero.starter.configcenter

import io.ktor.server.application.Application
import io.ktor.server.application.call
import io.ktor.server.config.ApplicationConfig
import site.addzero.platform.web.respondRaw
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.core.error.InstanceCreationException
import org.koin.ktor.ext.getKoin
import site.addzero.platform.web.allowAnonymous
import site.addzero.starter.AppStarter
import site.addzero.starter.web.ApiRoutingConfigSpi
import site.addzero.starter.web.WebStarter
import site.addzero.starter.web.installApiControllers

@Module
@Configuration
@ComponentScan("site.addzero.starter.configcenter")
class ConfigCenterStarterKoinModule

/** 运行期配置中心的宿主配置 SPI。 */
interface ConfigCenterConfigSpi {
    /** 端点路径（相对 API 前缀），默认 `/system/app-config`。 */
    val path: String
    /** 缓存秒数；0 表示每次请求都向来源要一份。 */
    val cacheSeconds: Long
}

@Single
class ApplicationConfigCenterConfigSpi(
    private val config: ApplicationConfig,
) : ConfigCenterConfigSpi {
    override val path: String
        get() = config.valueOrNull(PATH_KEY)?.let(::normalizePath) ?: DEFAULT_PATH

    override val cacheSeconds: Long
        get() = config.valueOrNull(CACHE_SECONDS_KEY)?.toLongOrNull()
            ?: RuntimeConfigurationCachePolicy.DEFAULT_CACHE_SECONDS

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)

    private fun normalizePath(value: String): String = "/${value.trim('/')}"
}

/**
 * 运行期配置中心。
 *
 * 三条设计取舍：
 * 1. **公开路由**（`allowAnonymous`）：登录页要用标题、logo 和登录页布局，此时还没有令牌；
 *    配置里只有品牌与开关，不含密钥、账号或任何租户数据。
 * 2. **不参与 REST 权限校验**：它不走 `ApiRouteGate` 之外的业务权限；页面包被停用仍应能拿到品牌配置，
 *    否则停用一个页面会让整站变白屏。
 * 3. **来源缺失时不报错、返回空对象**：宿主还没接数据库时前端拿到默认值即可，
 *    500 只会让排障的人误以为是配置中心坏了。
 */
@Named("configCenterStarter")
@Single
class ConfigCenterStarter(
    private val config: ConfigCenterConfigSpi,
    private val apiRoutingConfig: ApiRoutingConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 15

    override val dependsOn
        get() = setOf(WebStarter::class)

    override fun install(target: Application) {
        val provider = target.resolveProvider()
        val policy = RuntimeConfigurationCachePolicy(config.cacheSeconds)
        val cache = CachedRuntimeConfiguration(provider, policy)
        target.routing {
            installApiControllers(apiRoutingConfig.prefix) {
                installRuntimeConfigurationController(config.path, cache)
            }
        }
    }
}

/** 运行期配置只读端点；响应体形状是裸配置对象，由前端白名单收敛。 */
fun Route.installRuntimeConfigurationController(
    path: String,
    cache: CachedRuntimeConfiguration,
) {
    allowAnonymous {
        get(path) {
            val response = cache.current()
            call.respondRaw(response)
        }
    }
}

private fun Application.resolveProvider(): RuntimeConfigurationProvider =
    runCatching { getKoin().get<RuntimeConfigurationProvider>() }
        .getOrElse { cause ->
            // 宿主没注册来源是合法状态（例如纯静态演示），只有「注册了但创建失败」才是真故障。
            if (cause is InstanceCreationException || cause.cause is InstanceCreationException) {
                throw cause
            }
            RuntimeConfigurationProvider { emptyMap() }
        }

/** 带过期的缓存；`cacheSeconds = 0` 时退化为每次都问来源。 */
class CachedRuntimeConfiguration(
    private val provider: RuntimeConfigurationProvider,
    private val policy: RuntimeConfigurationCachePolicy,
) {
    private var snapshot: Map<String, Any?>? = null
    private var capturedAtNanos: Long = 0

    suspend fun current(): Map<String, Any?> {
        if (policy.cacheSeconds == 0L) {
            return provider.provide()
        }
        val cached = snapshot
        if (cached != null && ageSeconds() < policy.cacheSeconds) {
            return cached
        }
        return provider.provide().also { value ->
            snapshot = value
            capturedAtNanos = System.nanoTime()
        }
    }

    private fun ageSeconds(): Long = (System.nanoTime() - capturedAtNanos) / 1_000_000_000L
}

private const val PATH_KEY = "app.runtimeConfig.path"
private const val CACHE_SECONDS_KEY = "app.runtimeConfig.cacheSeconds"
private const val DEFAULT_PATH = "/system/app-config"
