package site.addzero.platform.web

import io.ktor.server.routing.Route
import io.ktor.server.routing.route
import site.addzero.platform.plugin.InstallablePlugin

interface Controller : InstallablePlugin<Route> {
    /** Controller 负责的主路由，用于路由识别和装配。 */
    val routeKey: String

    @Suppress("PARAMETER_NAME_CHANGED_ON_OVERRIDE")
    override fun install(route: Route) {
        route.route(routeKey) {
            installEndpoints()
        }
    }

    /** 在主路由下安装当前 Controller 的端点。 */
    fun Route.installEndpoints() = Unit
}

/** 在开发环境需要不同安装策略的 Controller。 */
interface DevelopmentController : Controller {
    /** 安装仅在开发环境开放的路由形态。 */
    fun installForDevelopment(route: Route)
}
