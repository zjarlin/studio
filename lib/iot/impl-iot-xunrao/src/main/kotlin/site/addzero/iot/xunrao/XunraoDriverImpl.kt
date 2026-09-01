package site.addzero.iot.xunrao

import org.koin.core.annotation.Single
import site.addzero.iot.driver.IotCodecSpi
import site.addzero.iot.driver.DriverCapabilityDescriptor
import site.addzero.iot.driver.DriverOperation
import site.addzero.iot.driver.DriverTransport
import site.addzero.iot.driver.InboundFrame
import site.addzero.iot.driver.IotEventEnvelope
import site.addzero.iot.driver.IotEventType
import site.addzero.iot.driver.OutboundFrame
import site.addzero.iot.driver.ThingServiceCommand
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.StringNode
import java.math.BigDecimal
import java.math.RoundingMode

@Single
class XunraoDriverImpl(
    private val objectMapper: ObjectMapper,
) : IotCodecSpi {
    private val configSchema = readResource("xunrao-config-schema.json")
    private val bindingSchema = readResource("xunrao-binding-schema.json")
    private val defaultConfig = readResource("xunrao-default-config.json")

    override val capabilities = listOf(
        capability(UPSTREAM, "讯饶网关", setOf(DriverOperation.DECODE)),
        capability(COMMAND, "讯饶网关-空开", setOf(DriverOperation.ENCODE)),
    )

    override suspend fun decode(frame: InboundFrame, config: JsonNode): List<IotEventEnvelope> {
        require(frame.capabilityKey == UPSTREAM) { "讯饶能力不支持上报解码: ${frame.capabilityKey}" }
        val root = objectMapper.readTree(frame.payload)
        val devices = root.requiredArray(config.requiredText("devicesField"))
        val occurredAt = root[config.requiredText("timestampField")]?.longValue()
            ?.let { timestamp -> toEpochMillis(timestamp, config.requiredText("timestampUnit")) }
            ?: System.currentTimeMillis()
        val sourceNodeField = config.requiredText("sourceNodeField")
        val dataField = config.requiredText("dataField")
        val identifierField = config.requiredText("identifierField")
        val valueField = config.requiredText("valueField")
        val decimalScale = config["decimalScale"]?.intValue() ?: 3

        return devices.flatMap { device ->
            val sourceNodeKey = device[sourceNodeField]?.stringValue()
                ?: throw IllegalArgumentException("讯饶报文缺少设备字段: $sourceNodeField")
            device.requiredArray(dataField).map { data ->
                val identifier = data[identifierField]?.stringValue()
                    ?: throw IllegalArgumentException("讯饶报文缺少标识字段: $identifierField")
                val value = data[valueField] ?: objectMapper.nullNode()
                IotEventEnvelope(
                    eventType = IotEventType.PROPERTY_REPORTED,
                    sourceNodeKey = sourceNodeKey,
                    thingIdentifier = identifier,
                    value = round(value, decimalScale),
                    occurredAtEpochMillis = occurredAt,
                )
            }
        }
    }

    override suspend fun encode(command: ThingServiceCommand, config: JsonNode): OutboundFrame {
        require(command.capabilityKey == COMMAND) { "讯饶能力不支持命令编码: ${command.capabilityKey}" }
        val gatewayDeviceKey = command.attributes["gatewayDeviceKey"]
            ?: throw IllegalArgumentException("讯饶命令缺少 gatewayDeviceKey")
        val value = command.parameters[config.requiredText("commandValueField")]
            ?: throw IllegalArgumentException("讯饶命令缺少配置的值字段")
        val data = objectMapper.createObjectNode().apply {
            put(config.requiredText("commandSourceNodeField"), command.sourceNodeKey)
            put(config.requiredText("commandIdentifierField"), command.thingIdentifier)
            set(config.requiredText("commandValueField"), value)
        }
        val payload = objectMapper.createObjectNode().apply {
            set(config.requiredText("commandRootField"), data)
        }
        val topic = config.requiredText("commandTopicTemplate")
            .replace("{gatewayDeviceKey}", gatewayDeviceKey)
        return OutboundFrame(
            channel = topic,
            payload = objectMapper.writeValueAsBytes(payload),
            attributes = mapOf("qos" to (config["commandQos"]?.intValue() ?: 1).toString()),
        )
    }

    private fun capability(
        key: String,
        name: String,
        operations: Set<DriverOperation>,
    ) = DriverCapabilityDescriptor(
        capabilityKey = key,
        displayName = name,
        vendor = "讯饶",
        version = "1.0.0",
        transport = DriverTransport.MQTT,
        operations = operations,
        configSchema = configSchema,
        bindingSchema = bindingSchema,
        defaultConfig = defaultConfig,
    )

    private fun round(value: JsonNode, scale: Int): JsonNode {
        if (!value.isNumber && !value.isString) {
            return value
        }
        val rawValue = if (value.isNumber) value.numberValue().toString() else value.stringValue()
        val decimal = rawValue.toBigDecimalOrNull() ?: return value
        return StringNode.valueOf(decimal.setScale(scale, RoundingMode.HALF_UP).toString())
    }

    private fun toEpochMillis(timestamp: Long, unit: String): Long = when (unit) {
        "SECONDS" -> timestamp * 1_000
        "MILLIS" -> timestamp
        else -> throw IllegalArgumentException("讯饶时间单位不支持: $unit")
    }

    private fun JsonNode.requiredText(field: String): String = this[field]?.stringValue()
        ?: throw IllegalArgumentException("讯饶配置缺少 $field")

    private fun JsonNode.requiredArray(field: String): List<JsonNode> {
        val node = this[field] ?: throw IllegalArgumentException("讯饶报文缺少数组字段: $field")
        require(node.isArray) { "讯饶字段必须是数组: $field" }
        return node.toList()
    }

    private fun readResource(name: String): JsonNode =
        requireNotNull(javaClass.getResourceAsStream("/$name")) { "缺少讯饶资源: $name" }
            .use(objectMapper::readTree)

    private companion object {
        const val UPSTREAM = "XUNRAO_WG1"
        const val COMMAND = "XUNRAO_WG1_KK"
    }
}
