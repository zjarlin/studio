package site.addzero.iot.reader

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

/** DI 网关的寄存器取位：解析与按位取值必须独立成立。 */
class RegisterBitAddressTest {
    @Test
    fun `解析寄存器取位地址`() {
        val holding = RegisterBitAddress.parse("holding-register:1.0")
        assertNotNull(holding)
        assertEquals("holding-register", holding!!.area)
        assertEquals(1, holding.register)
        assertEquals(0, holding.bit)
        // 读回整寄存器时用 PLC4X 能接受的地址
        assertEquals("holding-register:1:UINT", holding.registerAddress)

        val input = RegisterBitAddress.parse("input-register:300.15")
        assertEquals(15, input!!.bit)
        assertEquals(300, input.register)
    }

    @Test
    fun `非取位地址一律不匹配，交由 PLC4X 处理`() {
        listOf(
            "holding-register:1:REAL", "holding-register:1:UINT", "coil:1:BOOL",
            "discrete-input:1:BOOL", "input-register:3:INT", "holding-register:1",
            "holding-register:1.-1", "holding-register:x.0", "",
        ).forEach { address ->
            assertNull(RegisterBitAddress.parse(address), "不应把 $address 当成取位地址")
        }
    }

    @Test
    fun `线圈与离散输入不接受取位语法`() {
        // 这两个区本身就是位，写 .0 属于用法错误，必须显式拒绝而不是静默按普通地址处理
        assertNull(RegisterBitAddress.parse("coil:1.0"))
        assertNull(RegisterBitAddress.parse("discrete-input:1.0"))
    }

    @Test
    fun `位号越界被拒绝`() {
        // 语法匹配但位号非法：必须显式报错，不能静默当成普通地址或截断到 0~15
        assertThrows(IllegalArgumentException::class.java) { RegisterBitAddress.parse("holding-register:1.16") }
        assertThrows(IllegalArgumentException::class.java) { RegisterBitAddress.parse("holding-register:1.99") }
    }

    @Test
    fun `按位取值覆盖 16 位与常见取值`() {
        // 0x8001 = bit0 与 bit15 置位
        assertTrue(bitOf(0x8001, 0, "a"))
        assertTrue(bitOf(0x8001, 15, "a"))
        assertFalse(bitOf(0x8001, 1, "a"))
        assertFalse(bitOf(0x8001, 14, "a"))
        // 字符串形态的寄存器值（部分驱动把 UINT 读成字符串）也要能取位
        assertTrue(bitOf("3", 0, "b"))
        assertTrue(bitOf("3", 1, "b"))
        assertFalse(bitOf("3", 2, "b"))
    }

    @Test
    fun `无法解释为整数时显式报错而不是猜`() {
        assertThrows(IllegalArgumentException::class.java) { bitOf(null, 0, "x") }
        assertThrows(IllegalArgumentException::class.java) { bitOf("abc", 0, "x") }
        assertThrows(IllegalArgumentException::class.java) { bitOf(true, 0, "x") }
    }
}
