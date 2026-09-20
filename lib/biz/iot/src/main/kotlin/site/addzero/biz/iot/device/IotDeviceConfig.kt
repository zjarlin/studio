package site.addzero.biz.iot.device
import site.addzero.iot.driver.*

import site.addzero.biz.iot.device.generated.dto.IotDeviceDisplay2DConfig
import site.addzero.biz.iot.device.generated.dto.IotDeviceDisplay3DConfig
import site.addzero.biz.iot.device.generated.dto.IotDeviceDisplayConfig
import site.addzero.biz.iot.device.generated.dto.ModbusConnectionConfig
import site.addzero.biz.iot.device.generated.dto.S7ConnectionConfig
import tools.jackson.core.JsonParser
import tools.jackson.databind.DeserializationContext
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ValueDeserializer

/** 端口整数值，未配置时使用 502。 */
val ModbusConnectionConfig.portInt: Int get() = port?.toIntOrNull() ?: 502

/** 从站地址整数值，未配置时使用 1。 */
val ModbusConnectionConfig.unitIdInt: Int get() = unitId?.toIntOrNull() ?: 1

/** 起始地址整数值，未配置时使用 0。 */
val ModbusConnectionConfig.baseAddressInt: Int get() = baseAddress?.toIntOrNull() ?: 0

/** 端口整数值，未配置时使用 102。 */
val S7ConnectionConfig.portInt: Int get() = port?.toIntOrNull() ?: 102

/** PLC 型号，未配置时使用 S200_SMART。 */
val S7ConnectionConfig.plcTypeDefault: String get() = plcType ?: "S200_SMART"

/** 兼容历史字符串和判别类型写法，并统一输出复合对象。 */
class IotDeviceDisplayConfigDeserializer : ValueDeserializer<IotDeviceDisplayConfig>() {
    override fun deserialize(parser: JsonParser, context: DeserializationContext): IotDeviceDisplayConfig {
        val input = context.readTree(parser).unwrapLegacyString(parser, context)
        if (!input.isObject) {
            return context.reportInputMismatch(
                IotDeviceDisplayConfig::class.java,
                "设备展示配置必须是 JSON 对象",
            )
        }

        return when (val type = input["type"]?.asString()?.trim()?.takeIf(String::isNotEmpty)) {
            null -> input.toCompositeConfig(context)
            "2d" -> IotDeviceDisplayConfig(twoDimensional = input.to2DConfig(context))
            "3d" -> IotDeviceDisplayConfig(threeDimensional = input.to3DConfig(context))
            else -> context.reportInputMismatch(
                IotDeviceDisplayConfig::class.java,
                "不支持的设备展示配置类型: $type",
            )
        }
    }
}

private fun JsonNode.unwrapLegacyString(
    parser: JsonParser,
    context: DeserializationContext,
): JsonNode {
    if (!isString) {
        return this
    }

    val content = asString().trim()
    if (content.isEmpty()) {
        return context.reportInputMismatch(
            IotDeviceDisplayConfig::class.java,
            "设备展示配置字符串不能为空",
        )
    }

    return parser.objectReadContext().createParser(content).use(context::readTree)
}

private fun JsonNode.toCompositeConfig(context: DeserializationContext): IotDeviceDisplayConfig {
    val knownProperties = setOf("twoDimensional", "threeDimensional")
    val extensions = properties()
        .asSequence()
        .filterNot { (name, _) -> name in knownProperties }
        .associate { (name, value) -> name to value }
    return IotDeviceDisplayConfig(
        twoDimensional = optionalObject("twoDimensional", context)?.to2DConfig(context),
        threeDimensional = optionalObject("threeDimensional", context)?.to3DConfig(context),
        extensions = extensions,
    )
}

private fun JsonNode.to2DConfig(context: DeserializationContext): IotDeviceDisplay2DConfig =
    IotDeviceDisplay2DConfig(
        x = optionalDouble("x", context),
        y = optionalDouble("y", context),
        height = optionalDouble("height", context),
        width = optionalDouble("width", context),
    )

private fun JsonNode.to3DConfig(context: DeserializationContext): IotDeviceDisplay3DConfig =
    IotDeviceDisplay3DConfig(
        x = optionalDouble("x", context),
        y = optionalDouble("y", context),
        z = optionalDouble("z", context),
        angle = optionalDouble("angle", context),
        moduleName = optionalString("moduleName", context),
    )

private fun JsonNode.optionalObject(name: String, context: DeserializationContext): JsonNode? {
    val value = this[name] ?: return null
    if (value.isNull) {
        return null
    }
    if (value.isObject) {
        return value
    }
    return context.reportInputMismatch(
        IotDeviceDisplayConfig::class.java,
        "设备展示配置字段 $name 必须是 JSON 对象",
    )
}

private fun JsonNode.optionalDouble(name: String, context: DeserializationContext): Double? {
    val value = this[name] ?: return null
    if (value.isNull) {
        return null
    }
    if (value.isNumber) {
        return value.asDouble()
    }
    if (value.isString) {
        val text = value.asString().trim()
        if (text.isEmpty()) {
            return null
        }
        return text.toDoubleOrNull() ?: context.reportInputMismatch(
            IotDeviceDisplayConfig::class.java,
            "设备展示配置字段 $name 必须是数字",
        )
    }
    return context.reportInputMismatch(
        IotDeviceDisplayConfig::class.java,
        "设备展示配置字段 $name 必须是数字",
    )
}

private fun JsonNode.optionalString(name: String, context: DeserializationContext): String? {
    val value = this[name] ?: return null
    if (value.isNull) {
        return null
    }
    if (value.isString) {
        return value.asString()
    }
    return context.reportInputMismatch(
        IotDeviceDisplayConfig::class.java,
        "设备展示配置字段 $name 必须是字符串",
    )
}
