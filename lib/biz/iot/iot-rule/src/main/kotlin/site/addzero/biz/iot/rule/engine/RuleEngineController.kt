package site.addzero.biz.iot.rule.engine

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.Controller
import java.time.Instant

@Single
class RuleEngineController(
    private val service: RuleEngineService,
) : Controller {
    override val routeKey: String = "/iot/general-rule-engine"

    override fun install(route: Route) {
        route.route(routeKey) {
            get("/catalog") {
                val response = service.catalog()
                call.respond(response)
            }

            get("/page") {
                val keyword: String? by call.queryParameters
                val statusText: String? by call.queryParameters
                val pageNo: Int? by call.queryParameters
                val pageSize: Int? by call.queryParameters
                val status = statusText?.trim()?.takeIf(String::isNotEmpty)?.let(::validateStatus)
                val response = service.list(keyword, status, pageNo ?: 1, pageSize ?: 10)
                call.respond(response)
            }

            get("/get") {
                val id: String by call.queryParameters
                val response = service.get(id)
                call.respond(response)
            }

            post("/create") {
                val input = call.receive<RuleDraftInput>()
                val response = service.create(input)
                call.respond(response)
            }

            put("/update") {
                val id: String by call.queryParameters
                val input = call.receive<RuleDraftInput>()
                val response = service.update(id, input)
                call.respond(response)
            }

            delete("/delete") {
                val id: String by call.queryParameters
                service.delete(id)
                call.respond(true)
            }

            post("/validate") {
                val id: String? by call.queryParameters
                val response = if (id == null) {
                    service.validate(call.receive<RuleDraftInput>())
                } else {
                    service.validate(requireNotNull(id))
                }
                call.respond(response)
            }

            post("/simulate") {
                val input = call.receive<RuleSimulationInput>()
                val response = service.simulate(input)
                call.respond(response)
            }

            post("/publish") {
                val id: String by call.queryParameters
                val expectedVersion: Long by call.queryParameters
                val response = service.publish(id, expectedVersion)
                call.respond(response)
            }

            post("/enable") {
                val id: String by call.queryParameters
                val response = service.enable(id)
                call.respond(response)
            }

            post("/disable") {
                val id: String by call.queryParameters
                val response = service.disable(id)
                call.respond(response)
            }

            get("/versions") {
                val id: String by call.queryParameters
                val response = service.versions(id)
                call.respond(response)
            }

            get("/executions") {
                val id: String by call.queryParameters
                val limit: Int? by call.queryParameters
                val response = service.executions(id, limit ?: 100)
                call.respond(response)
            }

            post("/run") {
                val versionId: String by call.queryParameters
                val fromText: String? by call.queryParameters
                val toText: String? by call.queryParameters
                val response = service.run(
                    versionId = versionId,
                    from = fromText?.let(Instant::parse),
                    to = toText?.let(Instant::parse),
                    triggerMode = RuleTriggerMode.MANUAL,
                )
                call.respond(response)
            }
        }
    }
}

internal fun RuleEngineController.validateStatus(status: String): RuleLifecycleState =
    runCatching { RuleLifecycleState.valueOf(status) }.getOrElse { throw ValidationException("规则状态不合法") }
