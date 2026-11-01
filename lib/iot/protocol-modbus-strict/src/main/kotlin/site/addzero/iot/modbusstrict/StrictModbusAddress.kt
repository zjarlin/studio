package site.addzero.iot.modbusstrict

/** 点位地址：`<区>:<地址>`，寄存器区可带 `:INT` 类型后缀，地址与 PLC4X 一致按 1 基书写。 */
internal data class StrictModbusAddress(
    val area: Area,
    /** 1 基地址，与 PLC4X 的书写方式一致；下发到 PDU 时减 1。 */
    val address: Int,
) {
    enum class Area(val functionCode: Int) {
        COIL(1),
        DISCRETE_INPUT(2),
        HOLDING_REGISTER(3),
        INPUT_REGISTER(4),
        ;

        val isBit: Boolean get() = this == COIL || this == DISCRETE_INPUT
    }

    val pduOffset: Int get() = address - 1

    companion object {
        fun parse(text: String): StrictModbusAddress {
            val parts = text.trim().split(':')
            require(parts.size in 2..3) { "地址须为 <区>:<地址>[:INT]，当前为 $text" }
            val area = when (parts[0].lowercase()) {
                "coil", "coils" -> Area.COIL
                "discrete-input", "discrete_input", "di" -> Area.DISCRETE_INPUT
                "holding-register", "holding_register", "hr" -> Area.HOLDING_REGISTER
                "input-register", "input_register", "ir" -> Area.INPUT_REGISTER
                else -> throw IllegalArgumentException("不支持的寄存器区 ${parts[0]}：$text")
            }
            if (parts.size == 3) {
                require(parts[2].uppercase().let { it == "INT" || it == "UINT" }) {
                    "寄存器区只接受 INT 或 UINT 类型后缀，当前为 ${parts[2]}：$text"
                }
            }
            val address = parts[1].toIntOrNull() ?: throw IllegalArgumentException("地址必须是整数：$text")
            require(address in 1..65536) { "地址须在 1 至 65536 之间（1 基书写）：$text" }
            return StrictModbusAddress(area, address)
        }
    }
}
