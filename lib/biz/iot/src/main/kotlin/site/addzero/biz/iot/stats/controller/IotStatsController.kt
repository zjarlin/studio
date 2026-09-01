package site.addzero.biz.iot.stats.controller
import site.addzero.iot.driver.*

import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.biz.iot.stats.generated.service.IotStatsService
import site.addzero.platform.web.Controller

/** IoT 仪表盘统计 Controller。 */
@Single
class IotStatsController(
    private val service: IotStatsService,
) : Controller {
    override val routeKey: String = "/iot/stats"

    override fun install(route: Route) {
        route.route(routeKey) {
            installIotStatsOperations(service)
        }
    }
}

internal fun Route.installIotStatsOperations(service: IotStatsService) {
    get("/dashboard") {
        val startTime: Long? by call.queryParameters
        val endTime: Long? by call.queryParameters
        val response = service.dashboard(
            startTime = startTime,
            endTime = endTime,
        )
        call.respond(response)
    }
    get("/overview") {
        val response = service.overview()
        call.respond(response)
    }
    get("/message-trend") {
        val startTime: Long? by call.queryParameters
        val endTime: Long? by call.queryParameters
        val response = service.messageTrend(
            startTime = startTime,
            endTime = endTime,
        )
        call.respond(response)
    }
    get("/device-distribution") {
        val response = service.deviceDistribution()
        call.respond(response)
    }
}
