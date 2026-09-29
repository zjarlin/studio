package site.addzero.biz.site.about.controller

import io.ktor.http.content.NullBody
import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import org.koin.core.annotation.Single
import site.addzero.biz.site.about.generated.service.AboutService
import site.addzero.biz.site.about.generated.service.CompanyProfileService
import site.addzero.biz.site.common.siteOperation
import site.addzero.platform.web.Controller
import site.addzero.platform.web.allowAnonymous

/** 关于我们业务 Controller。 */
@Single
class AboutController(
    private val service: AboutService,
    private val companyProfileService: CompanyProfileService,
) : Controller {
    override val routeKey: String = "/api/public/about"
    override fun install(route: Route) {
        route.allowAnonymous {
            route("/api/public/about") {
                get("/company") {
                    val response = companyProfileService.findById(SINGLETON_RECORD_ID)
                    val payload = response ?: NullBody
                    call.respond(payload)
                }
                    .siteOperation("查询公司介绍", "官网关于我们")
                get("/history") {
                    val response = service.history(true)
                    call.respond(response)
                }
                    .siteOperation("查询发展历程", "官网关于我们")
                get("/certificates") {
                    val response = service.certificates(true)
                    call.respond(response)
                }
                    .siteOperation("查询公司资质", "官网关于我们")
            }
        }
    }
}

private const val SINGLETON_RECORD_ID = 1L
