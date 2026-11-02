package site.addzero.iot.reader

/**
 * 寄存器取位地址：`<存储区>:<寄存器地址>.<位号>`（例如 `holding-register:101.0`）。
 *
 * DI 网关（数字量输入网关）的常见形态是**一个寄存器打包 16 路 DI**：读回 16 位后按位判断。
 * PLC4X 1.0.0 的 Modbus 驱动没有这种语法（`holding-register:1.0` 会被判为无效地址），
 * 因此由平台侧解析：先按整寄存器读，再取出指定位。
 *
 * **地址基准与其它 Modbus 点位完全一致**：界面偏移为 0 基，写入存储时 +1 变成
 * PLC4X 要求的 1 基地址（实测 PLC4X 报 "address must be greater than zero"）。
 * 本类直通该契约，不做二次加减——否则会整体错一个寄存器（实测写成 0 基 100 时读到了 99）。
 */
internal data class RegisterBitAddress(
    val area: String,
    val register: Int,
    val bit: Int,
) {
    /** 读回整寄存器时使用的地址（PLC4X 能接受的形态）。 */
    val registerAddress: String get() = "$area:$register:UINT"

    companion object {
        /** 位打包只对寄存器区有意义；线圈/离散输入本身就是位，不需要取位。 */
        private val BIT_PACKABLE_AREAS = setOf("holding-register", "input-register")

        fun parse(address: String): RegisterBitAddress? {
            val match = PATTERN.matchEntire(address.trim()) ?: return null
            val area = match.groupValues[1].lowercase()
            if (area !in BIT_PACKABLE_AREAS) return null
            val register = match.groupValues[2].toIntOrNull() ?: return null
            val bit = match.groupValues[3].toIntOrNull() ?: return null
            // 与 PLC4X 一致：寄存器必须为正（1 基），不接受 0。
            require(register >= 1) { "寄存器地址须为 1 基正整数（PLC4X 拒绝 0）：$address" }
            require(bit in 0..15) { "位号须在 0 至 15 之间：$address" }
            return RegisterBitAddress(area, register, bit)
        }

        /** 只匹配 `<寄存器区>:<地址>.<位>`，不匹配普通地址。 */
        private val PATTERN = Regex("^(holding-register|input-register):(\\d+)\\.(\\d+)$")
    }
}

/**
 * 生成「只翻转指定位」的新寄存器值，用于取位写入的 read-modify-write。
 *
 * 直接写整寄存器会覆盖同一寄存器里其它 DI 的状态，因此必须保留其余位。
 * 结果是 0..65535 的无符号整数；越界显式报错而不是静默截断。
 */
internal fun mergedRegisterValue(registerValue: Any?, bit: Int, desired: Boolean, address: String): Long {
    val number = when (registerValue) {
        null -> throw IllegalArgumentException("寄存器 $address 返回空值")
        is Number -> registerValue.toLong()
        is String -> registerValue.trim().toLongOrNull()
            ?: throw IllegalArgumentException("寄存器 $address 的取值不是整数：$registerValue")
        else -> throw IllegalArgumentException("寄存器 $address 的取值无法按位解释：$registerValue")
    }
    require(number in 0..0xFFFFL) { "寄存器 $address 的取值超出 16 位范围：$number" }
    val base = if (desired) number or (1L shl bit) else number and (1L shl bit).inv()
    return base and 0xFFFFL
}

/** 从整寄存器读数中取出指定位；值必须能解释为 16 位无符号整数。 */
internal fun bitOf(registerValue: Any?, bit: Int, address: String): Boolean {
    val number = when (registerValue) {
        null -> throw IllegalArgumentException("寄存器 $address 返回空值")
        is Number -> registerValue.toLong()
        is String -> registerValue.trim().toLongOrNull()
            ?: throw IllegalArgumentException("寄存器 $address 的取值不是整数：$registerValue")
        else -> throw IllegalArgumentException("寄存器 $address 的取值无法按位解释：$registerValue")
    }
    return (number shr bit) and 1L == 1L
}
