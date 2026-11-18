package site.addzero.iot.s7

import org.koin.core.annotation.Single
import site.addzero.iot.driver.*
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper

@Single
class S7DriverImpl(
    private val objectMapper: ObjectMapper,
) : IotCodecSpi {
    private val configSchema = readResource("s7-config-schema.json")
    private val bindingSchema = readResource("s7-binding-schema.json")

    override val capabilities = listOf(
        DriverCapabilityDescriptor(
            capabilityKey = "S7",
            displayName = "Siemens S7",
            vendor = "Siemens",
            version = "1.0.0",
            transport = DriverTransport.POLLING,
            operations = setOf(DriverOperation.DECODE, DriverOperation.ENCODE),
            configSchema = configSchema,
            bindingSchema = bindingSchema,
            defaultConfig = objectMapper.readTree("""{"host":"127.0.0.1","port":102,"rack":0,"slot":1}"""),
            pushIngestion = false,
        ),
    )

    override suspend fun decode(frame: InboundFrame, config: JsonNode): List<IotEventEnvelope> {
        val values = objectMapper.readTree(frame.payload)
        require(values.isObject) { "S7 轮询结果必须是标识到值的对象" }
        return values.properties().map { property ->
            IotEventEnvelope(
                eventType = IotEventType.PROPERTY_REPORTED,
                sourceNodeKey = frame.attributes["sourceNodeKey"],
                thingIdentifier = property.key,
                value = property.value,
                occurredAtEpochMillis = System.currentTimeMillis(),
            )
        }
    }

    override suspend fun encode(command: ThingServiceCommand, config: JsonNode): OutboundFrame {
        val request = objectMapper.createObjectNode().apply {
            put("thingIdentifier", command.thingIdentifier)
            set("parameters", command.parameters)
            set("connection", config)
        }
        return OutboundFrame(
            channel = command.sourceNodeKey.orEmpty(),
            payload = objectMapper.writeValueAsBytes(request),
        )
    }

    private fun readResource(name: String): JsonNode =
        requireNotNull(javaClass.getResourceAsStream("/$name")) { "缺少 S7 资源: $name" }
            .use(objectMapper::readTree)
}
