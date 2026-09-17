package site.addzero.iot.opcua

import org.junit.jupiter.api.Test
import org.eclipse.milo.opcua.stack.core.types.builtin.unsigned.Unsigned
import org.junit.jupiter.api.Assertions.*

class NodeValuesTest {
    @Test
    fun `无符号节点保留 SDK 数值类型并拒绝负数小数与溢出`() {
        assertEquals(Unsigned.ushort(65535), 65535L.asNative(Unsigned.ushort(0)))
        assertEquals(Unsigned.uint(4294967295L), 4294967295L.asNative(Unsigned.uint(0)))
        val maximum = "18446744073709551615".toBigDecimal()
        assertEquals(Unsigned.ulong(maximum.toBigInteger()), maximum.asNative(Unsigned.ulong(0)))
        assertThrows(Exception::class.java) { (-1).asNative(Unsigned.ushort(0)) }
        assertThrows(Exception::class.java) { 65536.asNative(Unsigned.ushort(0)) }
        assertThrows(Exception::class.java) { 1.5.asNative(Unsigned.ushort(0)) }
        assertArrayEquals(arrayOf(Unsigned.ushort(12)), listOf(12L).asNative(arrayOf(Unsigned.ushort(0))) as Array<*>)
    }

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
