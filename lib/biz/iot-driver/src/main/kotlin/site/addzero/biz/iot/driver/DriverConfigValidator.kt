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
        val capability = capabilityKey?.let(catalog::requireCapability)
        val schema = if (capability == null) {
            if (request.binding) ingestionRuntime.bindingSchema else ingestionRuntime.connectionSchema
        } else {
            if (request.binding) capability.bindingSchema else capability.configSchema
        }
        val operations = capability?.operations ?: setOf(DriverOperation.DECODE, DriverOperation.ENCODE)
        val transport = capability?.transport?.name ?: request.config["transport"]?.stringValue()
        val mode = request.config["mappingMode"]?.stringValue() ?: "single"
        val errors = validateNode(request.config, schema, "配置", operations, transport, mode)
        return DriverConfigValidationResult(errors.isEmpty(), errors)
    }
}

/** 与前端 schemaForContext 同构：隐藏的字段不得成为必填错误。 */
private fun visibleInContext(
    property: JsonNode?,
    operations: Set<DriverOperation>,
    transport: String?,
    mode: String,
): Boolean {
    if (property == null) return true
    // 程序生成、界面不展示的字段不能要求用户填写。
    if (property["x-hidden"]?.booleanValue() == true) return false
    property["x-mode"]?.let { fieldModes ->
        val modes = if (fieldModes.isArray) fieldModes.stringValues() else listOfNotNull(fieldModes.stringValue())
        if (modes.isNotEmpty() && mode !in modes) return false
    }
    if (property["x-group"]?.stringValue() == "command" && DriverOperation.ENCODE !in operations) {
        return false
    }
    val transports = property["x-transports"] ?: return true
    if (!transports.isArray || transport == null) return true
    return transports.any { it.stringValue() == transport }
}

private fun validateNode(
    value: JsonNode?,
    schema: JsonNode,
    path: String,
    operations: Set<DriverOperation>,
    transport: String?,
    mode: String,
): List<String> {
    val errors = mutableListOf<String>()
    val expectedType = schema["type"]?.stringValue()
    if (!matchesType(value, expectedType)) {
        errors += "$path 类型必须为 $expectedType"
        return errors
    }
    if (expectedType == "object" && value != null) {
        val properties = schema["properties"]
        val required = schema["required"].stringValues().filter { name ->
            visibleInContext(properties?.get(name), operations, transport, mode)
        }
        required.filter { name -> value[name] == null || value[name].isNull }
            .forEach { name -> errors += "$path.$name 不能为空" }
        properties?.properties()?.asSequence()?.filter { visibleInContext(it.value, operations, transport, mode) }
            ?.forEach { property ->
                value[property.key]?.let { child ->
                    errors += validateNode(child, property.value, "$path.${property.key}", operations, transport, mode)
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
