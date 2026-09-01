package site.addzero.iot.sixin

import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import site.addzero.iot.driver.InboundFrame
import site.addzero.iot.driver.ThingServiceCommand
import site.addzero.platform.web.platformObjectMapper

class SixinDriverTest {
    private val mapper = platformObjectMapper()
    private val driver = SixinDriverImpl(mapper)
    private val config = driver.capabilities.first().defaultConfig!!

    @Test
    fun `decodes nested subdevice data`() = runBlocking {
        val events = driver.decode(
            InboundFrame(
                capabilityKey = "SIXIN_WG",
                channel = "/GW/user/get",
                payload = """{"ctime":"2026/08/24 16:00:00","subdev":{"A":{"data":{"YX36":1,"YC2":12.5}}}}""".encodeToByteArray(),
            ),
            config,
        )
        assertEquals(listOf("JXG9", "CXG6"), events.map { it.sourceNodeKey })
        assertEquals(listOf("YX36", "YC2"), events.map { it.thingIdentifier })
    }

    @Test
    fun `encodes configured command wrapper`() = runBlocking {
        val frame = driver.encode(
            ThingServiceCommand(
                capabilityKey = "SIXIN_WG_DIANLI",
                sourceNodeKey = "KBS",
                thingIdentifier = "YX36",
                parameters = mapper.readTree("""{"YX36":1}"""),
                attributes = mapOf("gatewayDeviceKey" to "GW"),
            ),
            config,
        )
        assertEquals("/GW/user/cmd/set", frame.channel)
        assertEquals("""{"KBS":{"data":{"YX36":1}}}""", frame.payload.decodeToString())
    }
}
