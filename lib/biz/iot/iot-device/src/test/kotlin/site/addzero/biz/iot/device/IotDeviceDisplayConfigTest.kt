package site.addzero.biz.iot.device
import site.addzero.iot.driver.*

import site.addzero.biz.iot.device.generated.dto.IotDeviceDisplayConfig

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import site.addzero.platform.web.platformObjectMapper

class IotDeviceDisplayConfigTest {
    private val mapper = platformObjectMapper()

    @Test
    fun `reads composite frontend display config`() {
        val config = mapper.readValue(
            """{"twoDimensional":{"x":45,"y":7.3,"width":16.5,"height":2.8},"threeDimensional":{"x":"82.09","y":"-9.26","z":"-90.54","moduleName":"","angle":"0"}}""",
            IotDeviceDisplayConfig::class.java,
        )

        assertEquals(45.0, config.twoDimensional?.x)
        assertEquals(16.5, config.twoDimensional?.width)
        assertEquals(82.09, config.threeDimensional?.x)
        assertEquals(0.0, config.threeDimensional?.angle)
        assertEquals("", config.threeDimensional?.moduleName)
    }

    @Test
    fun `reads legacy string and preserves extension fields`() {
        val config = mapper.readValue(
            """"{\"futureRenderer\":{\"enabled\":true},\"twoDimensional\":{},\"threeDimensional\":{\"moduleName\":\"\"}}"""",
            IotDeviceDisplayConfig::class.java,
        )

        assertNotNull(config.twoDimensional)
        assertNull(config.twoDimensional.x)
        assertEquals("", config.threeDimensional?.moduleName)
        assertEquals(true, config.extensions["futureRenderer"]?.get("enabled")?.asBoolean())

        val serialized = mapper.readTree(mapper.writeValueAsString(config))
        assertEquals(true, serialized["futureRenderer"]["enabled"].asBoolean())
    }

    @Test
    fun `reads tagged compatibility shapes into composite config`() {
        val twoDimensional = mapper.readValue(
            """{"type":"2d","x":1,"y":2,"width":3,"height":4}""",
            IotDeviceDisplayConfig::class.java,
        )
        val threeDimensional = mapper.readValue(
            """{"type":"3d","x":1,"y":2,"z":3,"angle":4,"moduleName":"cabinet"}""",
            IotDeviceDisplayConfig::class.java,
        )

        assertEquals(3.0, twoDimensional.twoDimensional?.width)
        assertNull(twoDimensional.threeDimensional)
        assertNull(threeDimensional.twoDimensional)
        assertEquals("cabinet", threeDimensional.threeDimensional?.moduleName)
    }
}
