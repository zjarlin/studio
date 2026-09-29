package site.addzero.iot.mqtt

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.DeviceConnection

class TopicAddressTest {
    @Test
    fun `字段映射遵循 JSON Pointer 转义且保留整个 JSON 值`() {
        val address = TopicAddress.parse("device/state#/power/a~1b/~0name")
        assertEquals(23.5, address.value(address.payload(23.5)))
        val root = TopicAddress.parse("device/state")
        assertEquals(listOf(1, true, "test"), root.value(root.payload(listOf(1, true, "test"))))
        assertEquals(7, TopicAddress.parse("device/state#/values/1").value("{\"values\":[3,7]}".toByteArray()))
    }

    @Test
    fun `非法主题未安装的驱动和未知连接选项在连接前拒绝`() {
        listOf("device/+", "device/#", "device/state#bad").forEach { source ->
            assertThrows(IllegalArgumentException::class.java) { TopicAddress.parse(source) }
        }
        assertThrows(IllegalArgumentException::class.java) { BrokerSettings(DeviceConnection("mqtt:tcp://localhost:1883", "plc4x:mqtt")) }
        assertThrows(IllegalArgumentException::class.java) { BrokerSettings(DeviceConnection("mqtt:tcp://localhost:1883?qos=3")) }
        assertThrows(IllegalArgumentException::class.java) { BrokerSettings(DeviceConnection("mqtt:ssl://localhost:8883?tls.verify=false")) }
    }
}
