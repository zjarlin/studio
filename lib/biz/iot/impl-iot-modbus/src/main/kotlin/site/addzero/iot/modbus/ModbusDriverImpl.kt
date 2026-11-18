package site.addzero.iot.modbus

import org.koin.core.annotation.Single
import site.addzero.iot.driver.*
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import java.util.concurrent.atomic.AtomicInteger

@Single
class ModbusDriverImpl(
    private val objectMapper: ObjectMapper,
) : IotCodecSpi {
    private val transactionIds = AtomicInteger(0)
    private val schema = readResource("modbus-config-schema.json")
    private val bindingSchema = readResource("modbus-binding-schema.json")

    override val capabilities = listOf(
        DriverCapabilityDescriptor(
            capabilityKey = CAPABILITY_KEY,
            displayName = "Modbus TCP",
            vendor = "通用",
            version = "1.0.0",
            transport = DriverTransport.TCP,
            operations = setOf(DriverOperation.DECODE, DriverOperation.ENCODE),
            configSchema = schema,
            bindingSchema = bindingSchema,
            defaultConfig = objectMapper.readTree("""{"host":"127.0.0.1","port":502,"unitId":1}"""),
            pushIngestion = false,
        ),
    )

    override suspend fun decode(frame: InboundFrame, config: JsonNode): List<IotEventEnvelope> {
        require(frame.capabilityKey == CAPABILITY_KEY) { "Modbus 能力不匹配: ${frame.capabilityKey}" }
        require(frame.payload.size >= 9) { "Modbus TCP 响应长度不足" }
        require(unsigned(frame.payload[2]) == 0 && unsigned(frame.payload[3]) == 0) { "Modbus 协议标识必须为 0" }
        val function = unsigned(frame.payload[7])
        require(function and 0x80 == 0) { "Modbus 设备返回异常码: ${unsigned(frame.payload[8])}" }
        val binding = frame.context
        val prefix = binding?.get("identifierPrefix")?.stringValue()
            ?: config["identifierPrefix"]?.stringValue()
            ?: defaultPrefix(function)
        // 点位绑定声明的协议偏移优先于连接默认起点，完整保留 0/1 基与从站等上下文。
        val startAddress = binding?.get("startAddress")?.intValue()
            ?: binding?.get("address")?.intValue()
            ?: config["startAddress"]?.intValue() ?: 0
        val unitId = binding?.get("unitId")?.intValue()
            ?: binding?.get("unit-id")?.intValue()
            ?: config["unitId"]?.intValue()
            ?: config["default-unit-identifier"]?.intValue()
        val byteOrder = binding?.get("byteOrder")?.stringValue()
            ?: config["byteOrder"]?.stringValue()
            ?: config["default-payload-byte-order"]?.stringValue()
        val values = when (function) {
            1, 2 -> decodeBits(frame.payload)
            3, 4 -> decodeRegisters(frame.payload)
            5, 6 -> listOf((unsigned(frame.payload[10]) shl 8) or unsigned(frame.payload[11]))
            else -> throw IllegalArgumentException("暂不支持 Modbus 功能码: $function")
        }
        return values.mapIndexed { index, value ->
            IotEventEnvelope(
                eventType = IotEventType.PROPERTY_REPORTED,
                sourceNodeKey = frame.attributes["sourceNodeKey"],
                thingIdentifier = "$prefix${startAddress + index}",
                value = objectMapper.valueToTree(value),
                occurredAtEpochMillis = System.currentTimeMillis(),
                attributes = buildMap {
                    put("functionCode", function.toString())
                    unitId?.let { put("unitId", it.toString()) }
                    byteOrder?.let { put("byteOrder", it) }
                },
            )
        }
    }

    override suspend fun encode(command: ThingServiceCommand, config: JsonNode): OutboundFrame {
        require(command.capabilityKey == CAPABILITY_KEY) { "Modbus 能力不匹配: ${command.capabilityKey}" }
        val function = command.parameters["functionCode"]?.intValue() ?: 3
        val address = command.parameters["address"]?.intValue()
            ?: throw IllegalArgumentException("Modbus 命令缺少 address")
        val unitId = command.parameters["unitId"]?.intValue() ?: config["unitId"]?.intValue() ?: 1
        val value = command.parameters["value"]?.intValue()
        val quantity = command.parameters["quantity"]?.intValue() ?: 1
        val bodyValue = when (function) {
            5 -> if (value == 1) 0xFF00 else 0
            6 -> value ?: throw IllegalArgumentException("Modbus FC06 命令缺少 value")
            1, 2, 3, 4 -> quantity
            else -> throw IllegalArgumentException("暂不支持 Modbus 功能码: $function")
        }
        val transactionId = transactionIds.updateAndGet { current -> if (current >= 65_535) 1 else current + 1 }
        val payload = byteArrayOf(
            high(transactionId), low(transactionId), 0, 0, 0, 6, unitId.toByte(), function.toByte(),
            high(address), low(address), high(bodyValue), low(bodyValue),
        )
        return OutboundFrame(
            channel = command.attributes["connectionKey"] ?: command.sourceNodeKey.orEmpty(),
            payload = payload,
            attributes = mapOf("payloadEncoding" to "HEX"),
        )
    }

    private fun decodeRegisters(payload: ByteArray): List<Int> {
        val byteCount = unsigned(payload[8])
        require(byteCount % 2 == 0 && payload.size >= 9 + byteCount) { "Modbus 寄存器响应长度不合法" }
        return (0 until byteCount step 2).map { offset ->
            (unsigned(payload[9 + offset]) shl 8) or unsigned(payload[10 + offset])
        }
    }

    private fun decodeBits(payload: ByteArray): List<Int> {
        val byteCount = unsigned(payload[8])
        require(payload.size >= 9 + byteCount) { "Modbus 位响应长度不合法" }
        return (0 until byteCount * 8).map { index ->
            (unsigned(payload[9 + index / 8]) shr (index % 8)) and 1
        }
    }

    private fun readResource(name: String): JsonNode =
        requireNotNull(javaClass.getResourceAsStream("/$name")) { "缺少 Modbus 资源: $name" }
            .use(objectMapper::readTree)

    private fun defaultPrefix(function: Int): String = if (function == 1 || function == 2) "coil_" else "register_"
    private fun unsigned(value: Byte): Int = value.toInt() and 0xFF
    private fun high(value: Int): Byte = (value ushr 8).toByte()
    private fun low(value: Int): Byte = value.toByte()

    private companion object {
        const val CAPABILITY_KEY = "MODBUS_TCP"
    }
}
