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
            get("/catalog") { call.respond(service.catalog()) }

            get("/page") {
                val keyword: String? by call.queryParameters
                val statusText: String? by call.queryParameters
                val pageNo: Int? by call.queryParameters
                val pageSize: Int? by call.queryParameters
                val status = statusText?.trim()?.takeIf(String::isNotEmpty)?.let(::validateStatus)
                call.respond(service.list(keyword, status, pageNo ?: 1, pageSize ?: 10))
            }

            get("/get") {
                val id: String by call.queryParameters
                call.respond(service.get(id))
            }

            post("/create") {
                call.respond(service.create(call.receive()))
            }

            put("/update") {
                val id: String by call.queryParameters
                call.respond(service.update(id, call.receive()))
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
                call.respond(service.simulate(call.receive()))
            }

            post("/publish") {
                val id: String by call.queryParameters
                val expectedVersion: Long by call.queryParameters
                call.respond(service.publish(id, expectedVersion))
            }

            post("/enable") {
                val id: String by call.queryParameters
                call.respond(service.enable(id))
            }

            post("/disable") {
                val id: String by call.queryParameters
                call.respond(service.disable(id))
            }

            get("/versions") {
                val id: String by call.queryParameters
                call.respond(service.versions(id))
            }

            get("/executions") {
                val id: String by call.queryParameters
                val limit: Int? by call.queryParameters
                call.respond(service.executions(id, limit ?: 100))
            }

            post("/run") {
                val versionId: String by call.queryParameters
                val fromText: String? by call.queryParameters
                val toText: String? by call.queryParameters
                call.respond(
                    service.run(
                        versionId = versionId,
                        from = fromText?.let(Instant::parse),
                        to = toText?.let(Instant::parse),
                        triggerMode = RuleTriggerMode.MANUAL,
                    ),
                )
            }
        }
    }
}

internal fun RuleEngineController.validateStatus(status: String): RuleLifecycleState =
    runCatching { RuleLifecycleState.valueOf(status) }.getOrElse { throw ValidationException("规则状态不合法") }
