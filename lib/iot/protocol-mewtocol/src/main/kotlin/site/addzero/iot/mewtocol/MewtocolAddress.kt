package site.addzero.iot.mewtocol

import java.util.Locale

/** MEWTOCOL 点位类型：字区寄存器或触点。 */
internal enum class MewtocolValueType(val words: Int) {
    BOOL(0), INT16(1), UINT16(1), INT32(2), UINT32(2), FLOAT32(2),
}

/**
 * 点位地址：`<区><地址>:<类型>`，例如 `DT100:FLOAT32`、`R0:BOOL`。
 *
 * 字区：DT/LD/FL（线上协议码 D/L/F）。字区只能使用 INT16/UINT16/INT32/UINT32/FLOAT32，
 * 32 位整数与 32 位浮点占两个连续字，低字在低地址。
 * 触点区：X/Y/R/T/C/L，只能使用 BOOL，接点号为十进制 0 到 9999。
 * WR 是 FP 系列内部字继电器，MEWTOCOL-COM 的 RDD 不读取该区，因此明确拒绝而不是映射到 DT。
 */
internal data class MewtocolAddress(
    val area: Char,
    val index: Int,
    val type: MewtocolValueType,
) {
    val isContact: Boolean get() = type == MewtocolValueType.BOOL

    /** 把该点位占用的连续字还原为工程值。 */
    fun decode(words: List<Int>): Any {
        require(words.size == type.words) { "MEWTOCOL 响应字数与点位类型不符" }
        return when (type) {
            MewtocolValueType.BOOL -> error("触点值不按字解码")
            MewtocolValueType.INT16 -> {
                val raw = words[0] and 0xffff
                if (raw and 0x8000 != 0) raw - 0x1_0000 else raw
            }
            MewtocolValueType.UINT16 -> words[0] and 0xffff
            MewtocolValueType.INT32 -> {
                val raw = combined(words)
                if (raw and 0x8000_0000L != 0L) raw - 0x1_0000_0000L else raw
            }
            MewtocolValueType.UINT32 -> combined(words)
            MewtocolValueType.FLOAT32 -> {
                val value = java.lang.Float.intBitsToFloat(combined(words).toInt()).toDouble()
                require(value.isFinite()) { "MEWTOCOL 响应包含非有限浮点数" }
                value
            }
        }
    }

    /** 触点值为单字符 0 或 1，其它取值一律拒绝。 */
    fun decodeContact(text: String): Boolean = when (text) {
        "0" -> false
        "1" -> true
        else -> throw IllegalArgumentException("MEWTOCOL 触点值必须为 0 或 1")
    }

    private fun combined(words: List<Int>): Long =
        ((words[1].toLong() and 0xffffL) shl 16) or (words[0].toLong() and 0xffffL)

    companion object {
        private val contactAreas = setOf('X', 'Y', 'R', 'T', 'C', 'L')
        private val pattern = Regex("^([A-Z]{1,2})([0-9]{1,5}):(BOOL|INT16|UINT16|INT32|UINT32|FLOAT32)$")

        fun parse(value: String): MewtocolAddress {
            val match = requireNotNull(pattern.matchEntire(value.uppercase(Locale.ROOT))) {
                "点位须为 DT100:FLOAT32、LD5:UINT16 或 R0:BOOL"
            }
            val area = match.groupValues[1]
            val type = MewtocolValueType.valueOf(match.groupValues[3])
            val index = match.groupValues[2].toInt()
            return if (type == MewtocolValueType.BOOL) {
                require(area.length == 1 && area[0] in contactAreas && index in 0..9999) {
                    "MEWTOCOL 触点区须为 X/Y/R/T/C/L，接点号 0 到 9999"
                }
                MewtocolAddress(area[0], index, type)
            } else {
                val code = when (area) {
                    "DT", "D" -> 'D'
                    "LD", "L" -> 'L'
                    "FL", "F" -> 'F'
                    else -> throw IllegalArgumentException("MEWTOCOL 字区须为 DT/LD/FL")
                }
                require(index + type.words <= 65536) { "点位跨越 MEWTOCOL 字地址边界" }
                MewtocolAddress(code, index, type)
            }
        }
    }
}
