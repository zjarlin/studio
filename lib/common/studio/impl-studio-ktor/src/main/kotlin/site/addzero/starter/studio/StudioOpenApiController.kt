package site.addzero.starter.studio

import io.ktor.server.routing.Route
import org.koin.core.Koin
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.resolveLowcodeContracts
import site.addzero.platform.web.Controller
import site.addzero.starter.openapi.installOpenApiRoute
import site.addzero.starter.web.ApiRoutePrefix

/**
 * 在 Studio 协议边界内暴露 OpenAPI 文档。
 * 后台管理页面与宿主同源，并携带登录态，因此无需知道后端内部的 API 前缀。
 */
class StudioOpenApiController(
    private val koin: Koin,
    private val apiPrefix: ApiRoutePrefix,
) : Controller {
    override val routeKey = "/openapi"

    override fun Route.installEndpoints() {
        installOpenApiRoute(
            lowcodeContractProvider = { koin.resolveLowcodeContracts() },
            apiPrefix = apiPrefix,
        )
    }
}
