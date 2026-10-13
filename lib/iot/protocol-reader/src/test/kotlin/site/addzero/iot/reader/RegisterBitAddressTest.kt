package site.addzero.iot.reader

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

/** DI 网关的寄存器取位：解析与按位取值必须独立成立。 */
class RegisterBitAddressTest {
    @Test
    fun `解析寄存器取位地址并按同一契约直通 PLC4X`() {
        val holding = RegisterBitAddress.parse("holding-register:101.0")
        assertNotNull(holding)
        assertEquals("holding-register", holding!!.area)
        assertEquals(101, holding.register)
        assertEquals(0, holding.bit)
        // 地址不做二次加减：存储里就是 1 基，PLC4X 也按 1 基解释。
        // 实测错位一次就会整体读偏一个寄存器（写 0 基 100 时读到了 99）。
        assertEquals("holding-register:101:UINT", holding.registerAddress)

        val input = RegisterBitAddress.parse("input-register:300.15")
        assertEquals(15, input!!.bit)
        assertEquals(300, input.register)
        assertEquals("input-register:300:UINT", input.registerAddress)
    }

    @Test
    fun `寄存器为 0 被拒绝（PLC4X 只接受 1 基）`() {
        // 实测 PLC4X 报 "address must be greater than zero"，这里提前挡住，
        // 避免到设备侧才失败、且失败信息指向驱动内部。
        assertThrows(IllegalArgumentException::class.java) { RegisterBitAddress.parse("holding-register:0.0") }
        assertThrows(IllegalArgumentException::class.java) { RegisterBitAddress.parse("input-register:0.7") }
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
    fun `取位写入只翻转目标位，保留同寄存器其它位`() {
        // 0b0000_0101（bit0 与 bit2 置位）：置 bit1 不得清掉 bit0/bit2
        assertEquals(0x0007L, mergedRegisterValue(0x0005, 1, true, "a"))
        // 清 bit2 不得影响 bit0
        assertEquals(0x0001L, mergedRegisterValue(0x0005, 2, false, "a"))
        // 幂等：已是目标状态时结果不变
        assertEquals(0x0005L, mergedRegisterValue(0x0005, 0, true, "a"))
        assertEquals(0x0004L, mergedRegisterValue(0x0005, 0, false, "a"))
        // 边界：bit15 与全 0 / 全 1
        assertEquals(0x8000L, mergedRegisterValue(0x0000, 15, true, "a"))
        assertEquals(0x7FFFL, mergedRegisterValue(0xFFFF, 15, false, "a"))
        assertEquals(0xFFFFL, mergedRegisterValue(0xFFFF, 0, true, "a"))
        // 字符串形态的寄存器值同样可写
        assertEquals(0x0007L, mergedRegisterValue("5", 1, true, "a"))
    }

    @Test
    fun `取位写入遇到异常寄存器值时显式报错，不静默截断`() {
        assertThrows(IllegalArgumentException::class.java) { mergedRegisterValue(null, 0, true, "a") }
        assertThrows(IllegalArgumentException::class.java) { mergedRegisterValue("abc", 0, true, "a") }
        assertThrows(IllegalArgumentException::class.java) { mergedRegisterValue(true, 0, true, "a") }
        // 超出 16 位必须报错：静默截断会破坏同寄存器其它位
        assertThrows(IllegalArgumentException::class.java) { mergedRegisterValue(0x10000, 0, true, "a") }
        assertThrows(IllegalArgumentException::class.java) { mergedRegisterValue(-1, 0, true, "a") }
    }

    @Test
    fun `无法解释为整数时显式报错而不是猜`() {
        assertThrows(IllegalArgumentException::class.java) { bitOf(null, 0, "x") }
        assertThrows(IllegalArgumentException::class.java) { bitOf("abc", 0, "x") }
        assertThrows(IllegalArgumentException::class.java) { bitOf(true, 0, "x") }
    }
}
