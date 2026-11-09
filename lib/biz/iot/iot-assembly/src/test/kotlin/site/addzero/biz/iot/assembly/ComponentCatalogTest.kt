package site.addzero.biz.iot.assembly

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class ComponentCatalogTest {
    @Test
    fun `组件标识由协议与物模型派生且可作为点位前缀`() {
        assertEquals("modbus-strict-meter", componentKey("modbus-strict-meter"))
        assertEquals("modbus_strict_meter", componentKey("Modbus Strict/Meter"))
        assertEquals("_3phase_meter", componentKey("3phase meter"))
        assertEquals("component", componentKey("///"))
    }

    @Test
    fun `实例键在同一组件键下取最小空闲序号`() {
        assertEquals("instance1", nextInstanceKey("meter", emptySet()))
        assertEquals("instance2", nextInstanceKey("meter", setOf("meter.instance1")))
        // 其他组件键的实例不占用当前组件键的序号。
        assertEquals("instance1", nextInstanceKey("light", setOf("meter.instance1", "meter.instance2")))
        assertEquals("instance2", nextInstanceKey("meter", setOf("meter.instance1", "meter.instance3")))
    }
}
