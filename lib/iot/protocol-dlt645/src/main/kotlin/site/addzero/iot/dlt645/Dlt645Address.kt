package site.addzero.iot.dlt645

import java.math.BigDecimal

/** 数据标识决定长度、倍率和符号；宿主只负责展示对应工程单位。 */
internal data class Dlt645Address(val identifier: ByteArray, val length: Int, val decimals: Int, val signed: Boolean) {
    fun decode(data: ByteArray): Double {
        require(data.size == length) { "DL/T 645 数据项长度错误" }
        val bytes = data.map { it.toInt() and 0xff }.toMutableList()
        val negative = signed && bytes.last() and 0x80 != 0
        if (signed) {
            bytes[bytes.lastIndex] = bytes.last() and 0x7f
        }
        require(bytes.all { it and 15 <= 9 && it shr 4 <= 9 }) { "DL/T 645 数据不是有效 BCD" }
        var value = 0L
        for (byte in bytes.asReversed()) {
            value = value * 100 + (byte shr 4) * 10 + (byte and 15)
        }
        val number = BigDecimal.valueOf(if (negative) -value else value)
        return number.movePointLeft(decimals).toDouble()
    }

    companion object {
        fun parse(address: String): Dlt645Address {
            require(Regex("[0-9a-fA-F]{8}").matches(address)) { "点位必须为八位十六进制数据标识 DI3DI2DI1DI0" }
            val di = address.chunked(2).map { it.toInt(16) }
            val format = when {
                di[0] == 0 && di[1] in 0..4 && di[2] in 0..4 && di[3] == 0 -> Triple(4, 2, false)
                di == listOf(2, 128, 0, 2) -> Triple(2, 2, false)
                di[0] == 2 && di[1] == 1 && di[2] in 1..3 && di[3] == 0 -> Triple(2, 1, false)
                di[0] == 2 && di[1] == 2 && di[2] in 1..3 && di[3] == 0 -> Triple(3, 3, true)
                di[0] == 2 && di[1] in 3..5 && di[2] in 0..3 && di[3] == 0 -> Triple(3, 4, true)
                di[0] == 2 && di[1] == 6 && di[2] in 0..3 && di[3] == 0 -> Triple(2, 3, true)
                else -> throw IllegalArgumentException("当前仅支持当前电能、电压、电流、功率、功率因数与频率的单数据项")
            }
            return Dlt645Address(di.reversed().map(Int::toByte).toByteArray(), format.first, format.second, format.third)
        }
    }
}
