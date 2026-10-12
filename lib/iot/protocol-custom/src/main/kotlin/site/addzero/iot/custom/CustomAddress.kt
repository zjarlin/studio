package site.addzero.iot.custom

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale

/** 自定义帧里的数值类型；大小固定，用于按字节偏移切分响应。 */
internal enum class CustomValueType(val bytes: Int) {
    BOOL(1), INT16(2), UINT16(2), INT32(4), UINT32(4), FLOAT32(4), FLOAT64(8);

    /** 解码一个值；大小不符或非有限数一律失败，绝不猜值。 */
    fun decode(slice: ByteArray, order: ByteOrder): Any {
        require(slice.size == bytes) { "自定义帧字段长度与类型不符：期望 $bytes 字节，实得 ${slice.size} 字节" }
        val buffer = ByteBuffer.wrap(slice).order(order)
        return when (this) {
            BOOL -> {
                val raw = slice[0].toInt() and 0xff
                require(raw <= 1) { "自定义帧的布尔字段必须是 0 或 1" }
                raw == 1
            }
            INT16 -> buffer.short.toInt()
            UINT16 -> buffer.short.toInt() and 0xffff
            INT32 -> buffer.int
            UINT32 -> buffer.int.toLong() and 0xffff_ffffL
            FLOAT32 -> {
                val value = buffer.float.toDouble()
                require(value.isFinite()) { "自定义帧包含非有限浮点数" }
                value
            }
            FLOAT64 -> {
                val value = buffer.double
                require(value.isFinite()) { "自定义帧包含非有限浮点数" }
                value
            }
        }
    }
}

/**
 * 点位地址：`<字节偏移>:<类型>`，例如 `0:FLOAT32`、`12:UINT16`。
 *
 * 自定义帧没有自描述结构，字段位置与类型必须由配置显式给出。
 * 支持的前缀：`@` 十进制字节偏移（默认）、`0x` 十六进制偏移。
 * 大端与字段内低字节顺序由连接参数 `byte-order` 决定，不在点位里混用。
 */
internal data class CustomField(val offset: Int, val type: CustomValueType) {
    val endExclusive: Int get() = offset + type.bytes

    companion object {
        fun parse(address: String): CustomField {
            val text = address.trim()
            val separator = text.indexOf(':')
            require(separator > 0) { "点位须为 <字节偏移>:<类型>，例如 0:FLOAT32" }
            val offsetText = text.substring(0, separator).lowercase(Locale.ROOT).removePrefix("@")
            val offset = when {
                offsetText.startsWith("0x") -> offsetText.removePrefix("0x").toIntOrNull(16)
                else -> offsetText.toIntOrNull()
            } ?: throw IllegalArgumentException("点位字节偏移不是合法整数：$offsetText")
            require(offset >= 0 && offset < 65536) { "点位字节偏移超出 0 到 65535" }
            val type = CustomValueType.entries.firstOrNull { it.name == text.substring(separator + 1).uppercase(Locale.ROOT) }
                ?: throw IllegalArgumentException("点位类型须为 BOOL/INT16/UINT16/INT32/UINT32/FLOAT32/FLOAT64")
            return CustomField(offset, type)
        }
    }
}
