package site.addzero.platform.web

import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.ApplicationCallPipeline
import io.ktor.server.request.path
import io.ktor.server.response.respondText
import io.ktor.server.routing.Route
import io.ktor.server.routing.RoutingNode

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

/**
 * 在 API 路由边界统一执行插件准入检查。
 *
 * 命中被停用插件的接口直接 404 并结束管线，避免半装配的接口继续对外提供服务。
 *
 * 这里直接拦截路由节点的 Plugins 阶段，而不是插件的 `onCall` 钩子：
 * `OnCallContext` 继承的 `CallContext.finish()` 在 Ktor 3.5 起是 internal（仅供框架测试），
 * 外部模块无法调用；`PipelineContext.finish()` 才是公开的短路 API。
 * 拦截器挂在边界节点上，会随 Ktor 的管线合并覆盖其下所有子路由。
 */
fun Route.installApiRouteGate(gate: ApiRouteGate?, pathPrefix: String) {
    if (gate == null) return
    val node = this as? RoutingNode
        ?: error("ApiRouteGate 只能安装在 Ktor 路由节点上: $this")
    node.intercept(ApplicationCallPipeline.Plugins) {
        val currentCall = context
        val path = currentCall.request.path()
        val routeKey = when {
            pathPrefix.isEmpty() -> path
            path.startsWith(pathPrefix) -> path.removePrefix(pathPrefix)
            else -> path
        }
        if (!gate.admits(routeKey)) {
            // 响应后必须显式结束路由管线：运行期插件与 Controller 在同一管线里，
            // 只 respond 不 finish() 仍会继续执行已匹配到的 Controller。
            currentCall.respondText(
                text = """{"code":404,"msg":"插件已停用：${routeKey.jsonEscaped()}"}""",
                contentType = ContentType.Application.Json,
                status = HttpStatusCode.NotFound,
            )
            finish()
        }
    }
}

/** 把路径拼进 JSON 文本前转义，避免引号或反斜杠破坏响应体。 */
private fun String.jsonEscaped(): String =
    replace("\\", "\\\\").replace("\"", "\\\"")
