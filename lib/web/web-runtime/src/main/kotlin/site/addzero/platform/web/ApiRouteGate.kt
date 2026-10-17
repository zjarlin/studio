package site.addzero.platform.web

import io.ktor.http.HttpStatusCode
import io.ktor.server.application.createRouteScopedPlugin
import io.ktor.server.request.path
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.application.install

/**
 * 插件路由准入 SPI：宿主决定某条接口当前是否放行。
 *
 * 内核只负责在路由边界调用它，不关心准入规则来自清单、配置还是数据库。
 * 未提供实现时接口全部放行，保持其他宿主的行为不变。
 */
fun interface ApiRouteGate {
    /** `routeKey` 是去掉 API 前缀后的接口基址，例如 `/iot/device/page` 的基址是 `/iot/device`。 */
    fun admits(routeKey: String): Boolean
}

internal class ApiRouteGateConfig {
    var gate: ApiRouteGate? = null
    var pathPrefix: String = ""
}

/**
 * 在 API 路由边界统一执行插件准入检查。
 *
 * 命中被停用插件的接口直接 404 并结束管线，避免半装配的接口继续对外提供服务。
 */
private val PluginRouteGate = createRouteScopedPlugin(
    name = "PluginRouteGate",
    createConfiguration = ::ApiRouteGateConfig,
) {
    val gate = pluginConfig.gate
    val pathPrefix = pluginConfig.pathPrefix
    if (gate != null) {
        onCall { call ->
            val path = call.request.path()
            val routeKey = when {
                pathPrefix.isEmpty() -> path
                path.startsWith(pathPrefix) -> path.removePrefix(pathPrefix)
                else -> path
            }
            if (!gate.admits(routeKey)) {
                // onCall 里响应后 Ktor 不会再进入路由处理，Controller 不会被执行。
                call.respond(HttpStatusCode.NotFound, mapOf("code" to 404, "msg" to "插件已停用：$routeKey"))
            }
        }
    }
}

/** 在 API 边界安装插件准入；未提供准入实现时不做任何事。 */
fun Route.installApiRouteGate(gate: ApiRouteGate?, pathPrefix: String) {
    if (gate == null) return
    install(PluginRouteGate) {
        this.gate = gate
        this.pathPrefix = pathPrefix
    }
}
