package site.addzero.biz.iot.ingestion

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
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
    private val runtime: ThingModelIngestionRuntime,
) : Controller {
    override val routeKey = "/iot/ingestion"

    override fun install(route: Route) {
        route.route(routeKey) {
            // 未选择专有编解码能力时，界面按通用 JSON 映射渲染字段；暴露该 Schema 供前端生成表单。
            get("/connection-schema") {
                val response = runtime.connectionSchema
                call.respond(response)
            }
            get("/binding-schema") {
                val response = runtime.bindingSchema
                call.respond(response)
            }
            // 校验与预览按请求中的能力键分发：null 走通用映射，非空走对应专有编解码。
            post("/config/validate") {
                val request = call.receive<DriverConfigValidationRequest>()
                val response = validator.validate(request)
                call.respond(response)
            }
            post("/decode-preview") {
                val request = call.receive<DriverDecodeRequest>()
                val response = catalog.decode(request)
                call.respond(response)
            }
            post("/encode-preview") {
                val request = call.receive<DriverEncodeRequest>()
                val frame = catalog.encode(request)
                val response = frame.toPreview()
                call.respond(response)
            }
        }
    }
}
