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

@Single
class ThingModelIngestionController(
    private val service: InboundIngestionService,
) : Controller {
    override val routeKey = "/iot/thing-ingestion"

    override fun install(route: Route) {
        route.allowAnonymous {
            route(routeKey) {
                post("/ingest") {
                    call.respond(service.ingest(call.receive<InboundIngestionRequest>()))
                }
            }
        }
    }
}
