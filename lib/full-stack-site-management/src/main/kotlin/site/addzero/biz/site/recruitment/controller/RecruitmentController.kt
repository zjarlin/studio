package site.addzero.biz.site.recruitment.controller

import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.biz.site.common.siteOperation
import site.addzero.biz.site.recruitment.generated.service.RecruitmentService
import site.addzero.platform.web.Controller
import site.addzero.platform.web.allowAnonymous

/** 招聘业务 Controller。 */
@Single
class RecruitmentController(
    private val service: RecruitmentService,
) : Controller {
    override val routeKey: String = "/api/public/jobs"

    override fun install(route: Route) {
        route.allowAnonymous {
            route("/api/public/jobs") {
                get {
                    val page: Int? by call.queryParameters
                    val pageSize: Int? by call.queryParameters
                    val resolvedPage = page ?: 1
                    val resolvedPageSize = pageSize ?: 20
                    val response = service.jobs(true, resolvedPage, resolvedPageSize)
                    call.respond(response)
                }
                    .siteOperation("查询招聘职位列表", "官网招聘")
                get("/{id}") {
                    val id: Long by call.pathParameters
                    val response = service.get(id, true)
                    call.respond(response)
                }
                    .siteOperation("查询招聘职位详情", "官网招聘")
            }
        }
    }
}
