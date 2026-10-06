package site.addzero.iot.modbus

import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import site.addzero.iot.driver.InboundFrame
import site.addzero.iot.driver.ThingServiceCommand
import site.addzero.platform.web.platformObjectMapper

class ModbusDriverTest {
    private val mapper = platformObjectMapper()
    private val driver = ModbusDriverImpl(mapper)
    private val config = mapper.readTree("""{"unitId":1,"startAddress":10}""")

    @Test
    fun `decodes holding register response`() = runBlocking {
        val events = driver.decode(
            InboundFrame(
                capabilityKey = "MODBUS_TCP",
                channel = "connection-1",
                payload = hex("000100000007010304000A0014"),
            ),
            config,
        )

        assertEquals(listOf("register_10", "register_11"), events.map { it.thingIdentifier })
        assertEquals(listOf(10, 20), events.map { it.value?.intValue() })
    }

    @Test
    fun `uses binding context for register offset and unit`() = runBlocking {
        val context = mapper.readTree("""{"startAddress":418,"identifierPrefix":"holding-register:","unitId":7,"byteOrder":"LITTLE_ENDIAN"}""")
        val events = driver.decode(
            InboundFrame(
                capabilityKey = "MODBUS_TCP",
                channel = "connection-1",
                payload = hex("000100000007010304000A0014"),
                context = context,
            ),
            config,
        )

        assertEquals(listOf("holding-register:418", "holding-register:419"), events.map { it.thingIdentifier })
        assertEquals("7", events.first().attributes["unitId"])
        assertEquals("LITTLE_ENDIAN", events.first().attributes["byteOrder"])
    }

    @Test
    fun `binding schema exposes protocol context for thing model mapping`() {
        val bindingSchema = driver.capabilities.single().bindingSchema
        val properties = bindingSchema["properties"]
        listOf("address", "startAddress", "identifierPrefix", "unitId", "byteOrder").forEach { key ->
            assertNotNull(properties[key], "Modbus binding schema 缺少上下文字段: $key")
        }
    }

    @Test
    fun `encodes write single register command`() = runBlocking {
        val frame = driver.encode(
            ThingServiceCommand(
                capabilityKey = "MODBUS_TCP",
                sourceNodeKey = "connection-1",
                thingIdentifier = "register_12",
                parameters = mapper.readTree("""{"functionCode":6,"address":12,"value":42}"""),
            ),
            config,
        )

        assertEquals("connection-1", frame.channel)
        assertEquals("0001000000060106000C002A", frame.payload.toHex())
    }
}

private fun hex(value: String): ByteArray = value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()

private fun ByteArray.toHex(): String = joinToString("") { byte -> "%02X".format(byte.toInt() and 0xFF) }
