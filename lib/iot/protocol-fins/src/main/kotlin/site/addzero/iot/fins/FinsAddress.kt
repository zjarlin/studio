package site.addzero.iot.fins

import java.nio.ByteBuffer
import java.util.Locale

internal enum class FinsValueType(val bytes: Int) {
    BOOL(1), INT16(2), UINT16(2), INT32(4), UINT32(4), FLOAT32(4), FLOAT64(8),
}

internal data class FinsAddress(val area: Int, val word: Int, val bit: Int, val type: FinsValueType) {
    val count = if (type == FinsValueType.BOOL) 1 else type.bytes / 2

    fun decode(payload: ByteArray, lowWordFirst: Boolean): Any {
        require(payload.size == type.bytes) { "FINS 响应数据长度与点位类型不符" }
        if (type == FinsValueType.BOOL) {
            require(payload[0].toInt() in 0..1) { "FINS 位值必须为 0 或 1" }
            return payload[0].toInt() == 1
        }
        val ordered = if (lowWordFirst && payload.size > 2) {
            payload.toList().chunked(2).reversed().flatten().toByteArray()
        } else {
            payload
        }
        val buffer = ByteBuffer.wrap(ordered)
        val value = when (type) {
            FinsValueType.INT16 -> buffer.short.toInt()
            FinsValueType.UINT16 -> buffer.short.toInt() and 0xffff
            FinsValueType.INT32 -> buffer.int
            FinsValueType.UINT32 -> buffer.int.toLong() and 0xffff_ffffL
            FinsValueType.FLOAT32 -> buffer.float.toDouble()
            FinsValueType.FLOAT64 -> buffer.double
            FinsValueType.BOOL -> error("位值已单独处理")
        }
        require(value !is Double || value.isFinite()) { "FINS 响应包含非有限数值" }
        return value
    }

    companion object {
        private val pattern = Regex("^(CIO|DM|D|WR|W|HR|H|AR|A)([0-9]{1,5})(?:\\.([0-9]{1,2}))?:(BOOL|INT16|UINT16|INT32|UINT32|FLOAT32|FLOAT64)$")
        private val areas = mapOf("CIO" to 0xb0, "DM" to 0x82, "D" to 0x82,
            "WR" to 0xb1, "W" to 0xb1, "HR" to 0xb2, "H" to 0xb2, "AR" to 0xb3, "A" to 0xb3)

        fun parse(value: String): FinsAddress {
            val match = requireNotNull(pattern.matchEntire(value.uppercase(Locale.ROOT))) {
                "点位须为 DM100:FLOAT32 或 CIO0.0:BOOL；支持 CIO/DM/WR/HR/AR 区"
            }
            val word = match.groupValues[2].toInt()
            val bit = match.groupValues[3].toIntOrNull()
            val type = FinsValueType.valueOf(match.groupValues[4])
            require(word in 0..65535 && (bit == null || bit in 0..15)) { "FINS 字地址或位偏移超出范围" }
            require((type == FinsValueType.BOOL) == (bit != null)) { "BOOL 必须指定位偏移，其余类型不能指定位偏移" }
            val wordArea = areas.getValue(match.groupValues[1])
            val area = if (type == FinsValueType.BOOL) wordArea - 0x80 else wordArea
            val result = FinsAddress(area, word, bit ?: 0, type)
            require(word + result.count <= 65536) { "点位跨越 FINS 字地址边界" }
            return result
        }
    }
}
