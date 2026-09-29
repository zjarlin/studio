package site.addzero.biz.site.home.controller

import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import org.koin.core.annotation.Single
import site.addzero.biz.site.common.siteOperation
import site.addzero.biz.site.home.generated.service.HomeService
import site.addzero.platform.web.Controller
import site.addzero.platform.web.allowAnonymous

/** 首页内容业务 Controller。 */
@Single
class HomeController(
    private val service: HomeService,
) : Controller {
    override val routeKey: String = "/api/public/banners"

    override fun install(route: Route) {
        route.allowAnonymous {
            get("/api/public/banners") {
                val response = service.banners()
                call.respond(response)
            }.siteOperation("查询首页轮播图", "官网首页")

            get("/api/public/partners") {
                val response = service.partners()
                call.respond(response)
            }.siteOperation("查询合作伙伴", "官网首页")
        }
    }
}
