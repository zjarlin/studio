package site.addzero.biz.iot.thing
import site.addzero.iot.driver.*

import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.thing.generated.dto.IotThingEventSpec
import site.addzero.biz.iot.thing.generated.dto.IotThingPropertySpec

class LowcodeIotThingSpecGenerationTest {
    @Test
    fun `generates empty property and event marker specs from metadata`() {
        assertNotNull(IotThingPropertySpec())
        assertNotNull(IotThingEventSpec())
    }
}
