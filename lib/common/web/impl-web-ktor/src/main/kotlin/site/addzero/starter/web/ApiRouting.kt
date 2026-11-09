package site.addzero.starter.web

import io.ktor.server.config.ApplicationConfig
import io.ktor.server.routing.Route
import io.ktor.server.routing.route
import org.koin.core.annotation.Single
import site.addzero.platform.web.ApiRouteGate
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.installApiRouteGate

/** HTTP API 的规范化挂载前缀。 */
@ConsistentCopyVisibility
data class ApiRoutePrefix private constructor(
    val value: String,
) {
    fun prepend(path: String): String {
        require(path.startsWith('/')) { "API 路径必须以 / 开头: $path" }
        return value + path
    }

    override fun toString(): String = value.ifEmpty { "/" }

    companion object {
        val ROOT = ApiRoutePrefix("")

        fun parse(configuredValue: String?): ApiRoutePrefix {
            val value = configuredValue?.trim().orEmpty()
            if (value.isEmpty() || value == "/") {
                return ROOT
            }
            require(API_PREFIX_PATTERN.matches(value)) {
                "配置 $API_PREFIX_PATH 必须是 / 或以 / 开头且不以 / 结尾的 URL 路径"
            }
            return ApiRoutePrefix(value)
        }
    }
}

/** 从宿主 Ktor 配置读取 HTTP API 路由前缀。 */
@Single
class ApplicationConfigApiRoutingConfigSpi(
    private val config: ApplicationConfig,
) : ApiRoutingConfigSpi {
    override val prefix = ApiRoutePrefix.parse(config.propertyOrNull(API_PREFIX_PATH)?.getString())
}

/**
 * 在配置的公共前缀下安装 HTTP API。
 *
 * `gate` 是宿主提供的插件准入实现；未提供时全部放行。准入装在 API 边界上，
 * 覆盖所有子路由，不逐个 Controller 重复接线。
 */
fun Route.installApiControllers(
    prefix: ApiRoutePrefix,
    gate: ApiRouteGate? = null,
    install: Route.() -> Unit,
) {
    apiSecurityBoundary {
        installApiRouteGate(gate, prefix.value)
        if (prefix == ApiRoutePrefix.ROOT) {
            install()
        } else {
            route(prefix.value, install)
        }
    }
}

private const val API_PREFIX_PATH = "app.web.apiPrefix"
private val API_PREFIX_PATTERN = Regex("^/[A-Za-z0-9._~-]+(?:/[A-Za-z0-9._~-]+)*$")
