package site.addzero.biz.site.lead.controller

import io.ktor.http.HttpHeaders
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.plugins.origin
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.post
import org.koin.core.annotation.Single
import site.addzero.biz.site.common.siteJsonBodyOperation
import site.addzero.biz.site.lead.generated.dto.ContactLeadInput
import site.addzero.biz.site.lead.generated.dto.DemoBookingInput
import site.addzero.biz.site.lead.generated.service.LeadSubmissionService
import site.addzero.platform.web.Controller
import site.addzero.platform.web.allowAnonymous

/** 客户线索业务 Controller。 */
@Single
class LeadController(
    private val service: LeadSubmissionService,
) : Controller {
    override val routeKey: String = "/api/public/contact"

    override fun install(route: Route) {
        route.allowAnonymous {
            suspend fun ApplicationCall.submitContact() {
                val command = receive<ContactLeadInput>()
                val ip = clientIp()
                val userAgent = request.headers[HttpHeaders.UserAgent]
                val response = service.submitContact(command, ip, userAgent)
                respond(response)
            }
            post("/api/public/contact") {
                call.submitContact()
            }
                .siteJsonBodyOperation<ContactLeadInput>(
                    summary = "提交联系咨询",
                    tag = "官网客户线索",
                    bodyDescription = "填写称呼、手机号和咨询内容后提交。",
                )
            post("/api/leads/demo") {
                val command = call.receive<DemoBookingInput>()
                val ip = call.clientIp()
                val userAgent = call.request.headers[HttpHeaders.UserAgent]
                val response = service.submitDemo(command, ip, userAgent)
                call.respond(response)
            }.siteJsonBodyOperation<DemoBookingInput>(
                summary = "提交演示预约",
                tag = "官网客户线索",
                bodyDescription = "演示预约信息。",
            )
        }
    }
}

private fun ApplicationCall.clientIp(): String? =
    request.headers["X-Forwarded-For"]?.substringBefore(',')?.trim()?.takeIf(String::isNotEmpty)
        ?: request.headers["X-Real-IP"]?.trim()?.takeIf(String::isNotEmpty)
        ?: request.origin.remoteHost
