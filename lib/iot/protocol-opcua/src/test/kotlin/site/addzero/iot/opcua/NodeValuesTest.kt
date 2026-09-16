package site.addzero.iot.opcua

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Assertions.*

class NodeValuesTest {
    @Test
    fun `security declarations never silently downgrade through parameter aliases`() {
        val client = NodeDeviceClients.create()
        for (query in listOf("security-mode=Sign", "message-security=Sign", "securityPolicy=Basic256Sha256")) {
            assertThrows(IllegalArgumentException::class.java) {
                client.validate(site.addzero.iot.device.DeviceConnection("opc.tcp://127.0.0.1:4840?$query"))
            }
        }
        client.validate(site.addzero.iot.device.DeviceConnection("opc.tcp://127.0.0.1:4840?message-security=NONE"))
    }

    @Test
    fun `integer writes reject fractions and overflow`() {
        assertThrows(IllegalArgumentException::class.java) { 1.5.asNative(0L) }
        assertThrows(IllegalArgumentException::class.java) { 128.asNative(0.toByte()) }
        assertThrows(IllegalArgumentException::class.java) { 32768.asNative(0.toShort()) }
        assertEquals(127.toByte(), 127L.asNative(0.toByte()))
    }

    @Test
    fun `numeric arrays retain native element classes`() {
        val result = listOf(1L, 2L).asNative(arrayOf(0, 0))
        assertEquals(Array<Int>::class.java, result.javaClass)
        assertArrayEquals(arrayOf(1, 2), result as Array<*>)
        assertThrows(IllegalArgumentException::class.java) { listOf(1.5).asNative(arrayOf(0)) }
    }

    @Test
    fun `floating writes reject non finite conversion`() {
        assertThrows(IllegalArgumentException::class.java) { Double.MAX_VALUE.asNative(0.0f) }
        assertEquals(12.0, 12.asNative(0.0))
    }
}
