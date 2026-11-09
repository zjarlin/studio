package site.addzero.platform.web

import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.createRouteScopedPlugin
import io.ktor.server.application.install
import io.ktor.server.request.path
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route

/**
 * 插件路由准入 SPI：宿主决定某条接口当前是否放行。
 *
 * 内核只负责在路由边界调用它，不关心准入规则来自清单、配置还是数据库。
 * 未提供实现时接口全部放行，保持其他宿主的行为不变。
 */
fun interface ApiRouteGate {
    /** `routeKey` 是去掉 API 前缀后的接口基址，例如 `/example/resource/page` 的基址是 `/example/resource`。 */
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
                // 响应后必须显式结束路由管线：运行期插件与 Controller 在同一管线里，
                // 只 respond 不 finish() 仍会继续执行已匹配到的 Controller。
                call.respondText(
                    text = """{"code":404,"msg":"插件已停用：${routeKey.jsonEscaped()}"}""",
                    contentType = ContentType.Application.Json,
                    status = HttpStatusCode.NotFound,
                )
                finish()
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

/** 把路径拼进 JSON 文本前转义，避免引号或反斜杠破坏响应体。 */
private fun String.jsonEscaped(): String =
    replace("\\", "\\\\").replace("\"", "\\\"")
