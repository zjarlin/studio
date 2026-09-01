package site.addzero.iot.xunrao

import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import site.addzero.iot.driver.InboundFrame
import site.addzero.iot.driver.ThingServiceCommand
import tools.jackson.module.kotlin.jacksonObjectMapper

class XunraoDriverTest {
    private val mapper = jacksonObjectMapper()
    private val driver = XunraoDriverImpl(mapper)
    private val config = driver.capabilities.first().defaultConfig!!

    @Test
    fun `decodes device measurements`() = runBlocking {
        val events = driver.decode(
            InboundFrame(
                capabilityKey = "XUNRAO_WG1",
                channel = "/GW/user/get",
                payload = """{"ts":100,"devs":[{"dev":"K1","d":[{"m":"UA","v":"12.34567"}]}]}""".encodeToByteArray(),
            ),
            config,
        )

        assertEquals("K1", events.single().sourceNodeKey)
        assertEquals("UA", events.single().thingIdentifier)
        assertEquals("12.346", events.single().value?.stringValue())
        assertEquals(100_000, events.single().occurredAtEpochMillis)
    }

    @Test
    fun `encodes breaker command`() = runBlocking {
        val frame = driver.encode(
            ThingServiceCommand(
                capabilityKey = "XUNRAO_WG1_KK",
                sourceNodeKey = "K1",
                thingIdentifier = "SW",
                parameters = mapper.readTree("""{"v":"1"}"""),
                attributes = mapOf("gatewayDeviceKey" to "GW"),
            ),
            config,
        )

        assertEquals("/GW/user/cmd/set", frame.channel)
        assertEquals("""{"data":{"dev":"K1","m":"SW","v":"1"}}""", frame.payload.decodeToString())
    }
}
