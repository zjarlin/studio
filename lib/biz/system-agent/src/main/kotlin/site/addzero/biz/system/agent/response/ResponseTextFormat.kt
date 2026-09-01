/*
 * Responses text.format 与 Koog Schema 的转换及返回文本校验。
 */
package site.addzero.biz.system.agent.response

import ai.koog.prompt.params.LLMParams
import com.networknt.schema.InputFormat
import com.networknt.schema.SchemaRegistry
import com.networknt.schema.SpecificationVersion
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import site.addzero.biz.system.agent.response.execution.AgentExecutionErrorCode
import site.addzero.biz.system.agent.response.execution.AgentExecutionException
import tools.jackson.databind.JsonNode
import tools.jackson.module.kotlin.jacksonObjectMapper

internal fun JsonNode?.toTextSchema(): LLMParams.Schema? = when (formatType()) {
    null, "text" -> null
    "json_object" -> LLMParams.Schema.JSON.Basic(
        name = "response",
        schema = Json.parseToJsonElement("""{"type":"object"}""").jsonObject,
    )

    "json_schema" -> LLMParams.Schema.JSON.Standard(
        name = checkNotNull(this)["name"].stringValue(),
        schema = Json.parseToJsonElement(this["schema"].toString()).jsonObject,
    )

    else -> error("未校验的 Responses 文本格式: ${formatType()}")
}

internal fun String?.withTextFormat(format: JsonNode?): String? {
    val schema = format.validationSchema() ?: return this
    val constraint = "输出必须是且只能是符合以下 JSON Schema 的 JSON，不要使用 Markdown 代码块或附加说明：\n$schema"
    return listOfNotNull(this?.trim()?.takeIf(String::isNotEmpty), constraint).joinToString("\n\n")
}

internal fun JsonNode?.validateResponseText(text: String) {
    val schemaNode = validationSchema() ?: return
    try {
        val value = textFormatMapper.readTree(text.normalizeJsonOutput())
        val schema = textFormatSchemaRegistry.getSchema(schemaNode.toString(), InputFormat.JSON)
        val errors = schema.validate(value)
        require(errors.isEmpty()) {
            errors.joinToString("；") { error ->
                val location = error.instanceLocation.toString().ifBlank { "$" }
                "$location: ${error.message}"
            }
        }
    } catch (error: Exception) {
        throw AgentExecutionException(
            code = AgentExecutionErrorCode.INVALID_STRUCTURED_OUTPUT,
            clientMessage = "当前模型未返回符合 text.format 的 JSON，请重试或切换支持结构化输出的模型。",
            cause = error,
        )
    }
}

private fun JsonNode?.validationSchema(): JsonNode? = when (formatType()) {
    null, "text" -> null
    "json_object" -> textFormatMapper.readTree("""{"type":"object"}""")
    "json_schema" -> checkNotNull(this)["schema"]
    else -> error("未校验的 Responses 文本格式: ${formatType()}")
}

private fun JsonNode?.formatType(): String? = this?.get("type")?.stringValue()

private fun String.normalizeJsonOutput(): String {
    val normalized = trim()
    if (!normalized.startsWith("```") || !normalized.endsWith("```")) return normalized
    return normalized
        .removePrefix("```json")
        .removePrefix("```")
        .removeSuffix("```")
        .trim()
}

private val textFormatMapper = jacksonObjectMapper()
private val textFormatSchemaRegistry = SchemaRegistry.withDefaultDialect(
    SpecificationVersion.DRAFT_2020_12,
) { builder ->
    builder.schemaIdResolvers { resolvers -> resolvers.mapPrefix("schema:", "classpath:") }
}
