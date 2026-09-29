package site.addzero.biz.site.content.controller

import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.biz.site.common.siteOperation
import site.addzero.biz.site.content.RichContentKind
import site.addzero.biz.site.content.generated.service.ContentService
import site.addzero.platform.web.Controller
import site.addzero.platform.web.allowAnonymous

/** 产品与方案业务 Controller。 */
@Single
class ContentController(
    private val service: ContentService,
) : Controller {
    override val routeKey: String = "/api/public/products"

    override fun install(route: Route) {
        route.allowAnonymous {
            installContentEndpoints("products", "官网产品", RichContentKind.PRODUCT, service)
            installContentEndpoints("solutions", "官网解决方案", RichContentKind.SOLUTION, service)
        }
    }
}

/** 注册一类富文本内容的公开查询路由。 */
private fun Route.installContentEndpoints(
    path: String,
    displayName: String,
    kind: RichContentKind,
    service: ContentService,
) {
    route("/api/public/$path") {
        get {
            val category: String? by call.queryParameters
            val page: Int? by call.queryParameters
            val pageSize: Int? by call.queryParameters
            val resolvedPage = page ?: 1
            val resolvedPageSize = pageSize ?: 20
            val response = service.list(kind, true, category, resolvedPage, resolvedPageSize)
            call.respond(response)
        }.siteOperation("查询${displayName}列表", displayName)
        get("/{id}") {
            val id: Long by call.pathParameters
            val response = service.get(kind, id, publicOnly = true)
            call.respond(response)
        }.siteOperation("查询${displayName}详情", displayName)
    }
}
