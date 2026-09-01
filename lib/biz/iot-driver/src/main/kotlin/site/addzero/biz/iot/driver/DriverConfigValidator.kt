package site.addzero.biz.iot.driver
import site.addzero.iot.driver.*

import org.koin.core.annotation.Single
import site.addzero.biz.iot.ingestion.ThingModelIngestionRuntime
import tools.jackson.databind.JsonNode

@Single
class DriverConfigValidator(
    private val catalog: DriverCatalog,
    private val ingestionRuntime: ThingModelIngestionRuntime,
) {
    fun validate(request: DriverConfigValidationRequest): DriverConfigValidationResult {
        val capabilityKey = request.capabilityKey?.takeIf(String::isNotBlank)
        val schema = if (capabilityKey == null) {
            if (request.binding) ingestionRuntime.bindingSchema else ingestionRuntime.connectionSchema
        } else {
            val capability = catalog.requireCapability(capabilityKey)
            if (request.binding) capability.bindingSchema else capability.configSchema
        }
        val errors = validateNode(request.config, schema, "配置")
        return DriverConfigValidationResult(errors.isEmpty(), errors)
    }
}

private fun validateNode(value: JsonNode?, schema: JsonNode, path: String): List<String> {
    val errors = mutableListOf<String>()
    val expectedType = schema["type"]?.stringValue()
    if (!matchesType(value, expectedType)) {
        errors += "$path 类型必须为 $expectedType"
        return errors
    }
    if (expectedType == "object" && value != null) {
        val required = schema["required"].stringValues()
        required.filter { name -> value[name] == null || value[name].isNull }
            .forEach { name -> errors += "$path.$name 不能为空" }
        val properties = schema["properties"]
        properties?.properties()?.forEach { property ->
            value[property.key]?.let { child ->
                errors += validateNode(child, property.value, "$path.${property.key}")
            }
        }
    }
    val allowed = schema["enum"].stringValues()
    if (allowed.isNotEmpty() && value?.stringValue() !in allowed) {
        errors += "$path 必须是 ${allowed.joinToString()} 之一"
    }
    return errors
}

private fun JsonNode?.stringValues(): List<String> {
    val values = mutableListOf<String>()
    this?.forEach { element -> values += element.stringValue() }
    return values
}

private fun matchesType(value: JsonNode?, expectedType: String?): Boolean = when (expectedType) {
    null -> true
    "object" -> value?.isObject == true
    "array" -> value?.isArray == true
    "string" -> value?.isString == true
    "integer" -> value?.isIntegralNumber == true
    "number" -> value?.isNumber == true
    "boolean" -> value?.isBoolean == true
    else -> true
}
