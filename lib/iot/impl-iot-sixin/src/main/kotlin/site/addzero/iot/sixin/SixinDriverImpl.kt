package site.addzero.iot.sixin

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
import site.addzero.iot.driver.mapping.IdentifierRangeMapper
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

@Single
class SixinDriverImpl(
    private val objectMapper: ObjectMapper,
) : IotCodecSpi {
    private val rangeMapper = IdentifierRangeMapper()
    private val configSchema = readResource("sixin-config-schema.json")
    private val bindingSchema = readResource("sixin-binding-schema.json")
    private val defaultConfig = readResource("sixin-default-config.json")

    override val capabilities = listOf(
        capability(UPSTREAM, "四信网关", setOf(DriverOperation.DECODE)),
        capability(COMMAND, "四信网关-电力", setOf(DriverOperation.ENCODE)),
    )

    override suspend fun decode(frame: InboundFrame, config: JsonNode): List<IotEventEnvelope> {
        require(frame.capabilityKey == UPSTREAM) { "四信能力不支持上报解码: ${frame.capabilityKey}" }
        val root = objectMapper.readTree(frame.payload)
        val subdevices = root.requiredObject(config.requiredText("subdevicesField"))
        val occurredAt = parseTime(root[config.requiredText("timestampField")], config)
        val dataField = config.requiredText("dataField")
        val numberPattern = config.requiredText("identifierNumberPattern")
        val mappings = config["nodeMappings"] ?: throw IllegalArgumentException("四信配置缺少 nodeMappings")

        return subdevices.properties().flatMap { (_, subdevice) ->
            subdevice.requiredObject(dataField).properties().mapNotNull { (identifier, value) ->
                val sourceNodeKey = rangeMapper.resolve(identifier, numberPattern, mappings) ?: return@mapNotNull null
                IotEventEnvelope(
                    eventType = IotEventType.PROPERTY_REPORTED,
                    sourceNodeKey = sourceNodeKey,
                    thingIdentifier = identifier,
                    value = value,
                    occurredAtEpochMillis = occurredAt,
                )
            }
        }
    }

    override suspend fun encode(command: ThingServiceCommand, config: JsonNode): OutboundFrame {
        require(command.capabilityKey == COMMAND) { "四信能力不支持命令编码: ${command.capabilityKey}" }
        val gatewayDeviceKey = command.attributes["gatewayDeviceKey"]
            ?: throw IllegalArgumentException("四信命令缺少 gatewayDeviceKey")
        val devicePayload = objectMapper.createObjectNode().apply {
            set(config.requiredText("commandDataField"), command.parameters)
        }
        val payload = objectMapper.createObjectNode().apply {
            set(config.requiredText("commandDeviceField"), devicePayload)
        }
        return OutboundFrame(
            channel = config.requiredText("commandTopicTemplate").replace("{gatewayDeviceKey}", gatewayDeviceKey),
            payload = objectMapper.writeValueAsBytes(payload),
            attributes = mapOf("qos" to (config["commandQos"]?.intValue() ?: 1).toString()),
        )
    }

    private fun parseTime(value: JsonNode?, config: JsonNode): Long {
        if (value == null || value.isNull) {
            return System.currentTimeMillis()
        }
        val formatter = DateTimeFormatter.ofPattern(config.requiredText("timestampPattern"))
        val offset = ZoneOffset.ofHours(config["zoneOffsetHours"]?.intValue() ?: 0)
        return LocalDateTime.parse(value.stringValue(), formatter).toInstant(offset).toEpochMilli()
    }

    private fun capability(key: String, name: String, operations: Set<DriverOperation>) = DriverCapabilityDescriptor(
        capabilityKey = key,
        displayName = name,
        vendor = "四信",
        version = "1.0.0",
        transport = DriverTransport.MQTT,
        operations = operations,
        configSchema = configSchema,
        bindingSchema = bindingSchema,
        defaultConfig = defaultConfig,
    )

    private fun JsonNode.requiredText(field: String): String = this[field]?.stringValue()
        ?: throw IllegalArgumentException("四信配置缺少 $field")

    private fun JsonNode.requiredObject(field: String): JsonNode {
        val node = this[field] ?: throw IllegalArgumentException("四信报文缺少对象字段: $field")
        require(node.isObject) { "四信字段必须是对象: $field" }
        return node
    }

    private fun readResource(name: String): JsonNode =
        requireNotNull(javaClass.getResourceAsStream("/$name")) { "缺少四信资源: $name" }
            .use(objectMapper::readTree)

    private companion object {
        const val UPSTREAM = "SIXIN_WG"
        const val COMMAND = "SIXIN_WG_DIANLI"
    }
}
