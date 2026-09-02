package site.addzero.platform.lowcode

import io.ktor.http.HttpStatusCode
import io.ktor.server.application.call
import io.ktor.server.request.httpMethod
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.route
import site.addzero.platform.lowcode.generator.LowcodeHttpMethod
import site.addzero.platform.lowcode.generator.LsiLowcodeCustomOperation
import site.addzero.platform.web.dynamicApiRoute
import site.addzero.platform.web.platformObjectMapper
import tools.jackson.databind.ObjectMapper

data class DynamicOperation(
    val ownerSchemaName: String,
    val operation: LsiLowcodeCustomOperation,
    val pathParameters: Map<String, String> = emptyMap(),
)

interface DynamicOperationResolver {
    fun resolve(method: LowcodeHttpMethod, path: String): DynamicOperation?
}

fun Route.installDynamicOperations(
    resolvers: List<DynamicOperationResolver>,
    executor: StoredFunctionExecutor,
    objectMapper: ObjectMapper = platformObjectMapper(),
) {
    if (resolvers.isEmpty()) return
    dynamicApiRoute {
        route("{path...}") {
            handle {
                val method = LowcodeHttpMethod.entries.firstOrNull { value ->
                    value.name == call.request.httpMethod.value
                }
                val path = "/" + call.parameters.getAll("path").orEmpty().joinToString("/")
                val matches = method?.let { value -> resolvers.mapNotNull { it.resolve(value, path) } }.orEmpty()
                if (matches.isEmpty()) {
                    call.respond(HttpStatusCode.NotFound)
                    return@handle
                }
                require(matches.size == 1) { "动态 REST 操作重复: ${call.request.httpMethod.value} $path" }
                val match = matches.single()
                StoredFunctionOperationHandler(
                    operation = match.operation,
                    ownerSchemaName = match.ownerSchemaName,
                    executor = executor,
                    objectMapper = objectMapper,
                    pathParameters = match.pathParameters,
                ).handleHttp(call)
            }
        }
    }
}
