package site.addzero.biz.iot.ingestion

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import org.koin.core.annotation.Single
import site.addzero.biz.iot.driver.DriverCatalog
import site.addzero.iot.driver.DriverConfigValidationRequest
import site.addzero.biz.iot.driver.DriverConfigValidator
import site.addzero.iot.driver.DriverDecodeRequest
import site.addzero.iot.driver.DriverEncodeRequest
import site.addzero.biz.iot.driver.toPreview
import site.addzero.platform.web.Controller

@Single
class ThingModelIngestionController(
    private val catalog: DriverCatalog,
    private val validator: DriverConfigValidator,
) : Controller {
    override val routeKey = "/iot/ingestion"

    override fun install(route: Route) {
        route.route(routeKey) {
            post("/config/validate") {
                val request = call.receive<DriverConfigValidationRequest>()
                val response = validator.validate(request.copy(capabilityKey = null, binding = true))
                call.respond(response)
            }
            post("/decode-preview") {
                val request = call.receive<DriverDecodeRequest>()
                val response = catalog.decode(request.copy(capabilityKey = null))
                call.respond(response)
            }
            post("/encode-preview") {
                val request = call.receive<DriverEncodeRequest>()
                val frame = catalog.encode(request.copy(capabilityKey = null))
                val response = frame.toPreview()
                call.respond(response)
            }
        }
    }
}
