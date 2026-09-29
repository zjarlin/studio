package site.addzero.biz.iot.driver
import site.addzero.iot.driver.*

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.route
import org.koin.core.annotation.Single
import site.addzero.platform.web.Controller

@Single
class DriverController(
    private val catalog: DriverCatalog,
    private val validator: DriverConfigValidator,
) : Controller {
    override val routeKey: String = "/iot/driver"

    override fun install(route: Route) {
        route.route(routeKey) {
            get("/capabilities") {
                val response = catalog.listCapabilities()
                call.respond(response)
            }
            get("/capabilities/{capabilityKey}") {
                val capabilityKey = requireNotNull(call.parameters["capabilityKey"])
                val response = catalog.requireCapability(capabilityKey)
                call.respond(response)
            }
            get("/capability-group-list") {
                val response = catalog.listCapabilities().groupBy(DriverCapabilityDescriptor::vendor)
                    .toSortedMap()
                    .map { (vendor, capabilities) ->
                        DriverCapabilityGroup(vendor, capabilities.size, capabilities)
                    }
                call.respond(response)
            }
            post("/config/validate") {
                val command = call.receive<DriverConfigValidationRequest>()
                val response = validator.validate(command)
                call.respond(response)
            }
            post("/decode-preview") {
                val command = call.receive<DriverDecodeRequest>()
                val response = catalog.decode(command)
                call.respond(response)
            }
            post("/encode-preview") {
                val command = call.receive<DriverEncodeRequest>()
                val frame = catalog.encode(command)
                val response = frame.toPreview()
                call.respond(response)
            }
            post("/health-check") {
                val command = call.receive<DriverHealthCheckRequest>()
                val response = catalog.health(command)
                call.respond(response)
            }
        }
    }
}

internal fun OutboundFrame.toPreview(): DriverOutboundPreview = DriverOutboundPreview(
    channel = channel,
    payload = renderPayload(),
    payloadEncoding = payloadEncoding(),
    attributes = attributes,
)

private fun OutboundFrame.payloadEncoding(): PayloadEncoding =
    attributes["payloadEncoding"]?.let(PayloadEncoding::valueOf) ?: PayloadEncoding.TEXT

private fun OutboundFrame.renderPayload(): String = when (payloadEncoding()) {
    PayloadEncoding.TEXT -> payload.decodeToString()
    PayloadEncoding.HEX -> payload.joinToString("") { byte -> "%02X".format(byte.toInt() and 0xFF) }
    PayloadEncoding.BASE64 -> java.util.Base64.getEncoder().encodeToString(payload)
}
