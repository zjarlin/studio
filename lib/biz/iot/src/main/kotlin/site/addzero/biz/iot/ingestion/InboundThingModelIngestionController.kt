package site.addzero.biz.iot.ingestion

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import org.koin.core.annotation.Single
import site.addzero.platform.web.Controller
import site.addzero.platform.web.allowAnonymous

/**
 * 网关 HTTP 回调的公开入站端点。
 *
 * 独立于 `/iot/ingestion` 预览控制器命名，避免类名冲突导致匿名路由被覆盖；网关不具备平台登录态。
 */
@Single
class InboundThingModelIngestionController(
    private val service: InboundIngestionService,
) : Controller {
    override val routeKey = "/iot/thing-ingestion"

    override fun install(route: Route) {
        route.allowAnonymous {
            route(routeKey) {
                post("/ingest") {
                    val request = call.receive<InboundIngestionRequest>()
                    val response = service.ingest(request)
                    call.respond(response)
                }
            }
        }
    }
}
