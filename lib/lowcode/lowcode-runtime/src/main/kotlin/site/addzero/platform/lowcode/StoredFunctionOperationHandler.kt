package site.addzero.platform.lowcode

import io.ktor.server.application.ApplicationCall
import io.ktor.server.request.receiveText
import site.addzero.platform.lowcode.generator.LsiLowcodeCustomOperation
import site.addzero.platform.web.platformObjectMapper
import tools.jackson.databind.ObjectMapper

/** 用 Studio 持久化函数处理 HTTP 自定义操作。 */
class StoredFunctionOperationHandler(
    private val operation: LsiLowcodeCustomOperation,
    private val ownerSchemaName: String,
    private val executor: StoredFunctionExecutor,
    private val objectMapper: ObjectMapper = platformObjectMapper(),
    private val pathParameters: Map<String, String> = emptyMap(),
) : LowcodeCustomOperationHandler {
    override val operationKey: String = operation.operationKey(ownerSchemaName)

    override suspend fun handleHttp(call: ApplicationCall) {
        val arguments = buildMap {
            operation.parameters.forEach { parameter ->
                val values = if (parameter.schema.type == "array") {
                    if (parameter.required) {
                        call.requiredLowcodeParameters(parameter.location, parameter.name)
                    } else {
                        call.lowcodeParameters(parameter.location, parameter.name)
                    }
                } else {
                    listOf(
                        pathParameters[parameter.name] ?: if (parameter.required) {
                            call.requiredLowcodeParameter(parameter.location, parameter.name)
                        } else {
                            call.lowcodeParameter(parameter.location, parameter.name)
                        },
                    )
                }
                if (values.isNotEmpty() && (parameter.schema.type == "array" || values.first() != null)) {
                    val scalar = parameter.schema.items ?: parameter.schema
                    put(
                        parameter.name,
                        if (parameter.schema.type == "array") {
                            values.mapNotNull { value -> value?.toLowcodeArgument(scalar.type ?: "string", scalar.format) }
                        } else {
                            values.first()?.toLowcodeArgument(scalar.type ?: "string", scalar.format)
                        },
                    )
                }
            }
            operation.requestBody?.let {
                val body = call.receiveText().takeIf(String::isNotBlank)
                require(it.required.not() || body != null) { "请求体不能为空" }
                put("request", body?.let { value -> objectMapper.readValue(value, Any::class.java) })
            }
        }
        val response = executor.invoke(requireNotNull(operation.storedFunctionCode), arguments)
        call.respondOperationPayload(response, operation.responseEnvelope)
    }

}
