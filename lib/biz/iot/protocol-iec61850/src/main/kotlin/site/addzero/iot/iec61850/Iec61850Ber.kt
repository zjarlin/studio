package site.addzero.iot.iec61850

/**
 * BER 基础编解码。
 *
 * IEC 61850 的 MMS 映射运行在完整 ISO 栈上，各层都是 BER 编码：
 * TPKT/COTP 之上依次是 Session、Presentation、ACSE 与 MMS。
 * 这里只实现握手与读取所需的子集，不引入第三方 ASN.1 运行时。
 */
internal object Iec61850Ber {
    /** 编码 TLV；长度 < 128 用单字节，否则用长形式。 */
    fun tlv(tag: Int, body: ByteArray): ByteArray {
        val length = encodeLength(body.size)
        val out = ByteArray(1 + length.size + body.size)
        out[0] = tag.toByte()
        length.copyInto(out, 1)
        body.copyInto(out, 1 + length.size)
        return out
    }

    fun encodeLength(length: Int): ByteArray = when {
        length < 0x80 -> byteArrayOf(length.toByte())
        length < 0x100 -> byteArrayOf(0x81.toByte(), length.toByte())
        length < 0x10000 -> byteArrayOf(0x82.toByte(), (length shr 8).toByte(), length.toByte())
        else -> byteArrayOf(0x83.toByte(), (length shr 16).toByte(), (length shr 8).toByte(), length.toByte())
    }

    /** BER 无符号整数内容：最少字节，最高位为 1 时补前导 0。 */
    fun encodeUnsigned(value: Int): ByteArray {
        if (value == 0) return byteArrayOf(0)
        var raw = byteArrayOf(
            (value shr 24).toByte(), (value shr 16).toByte(), (value shr 8).toByte(), value.toByte(),
        ).dropWhile { it.toInt() == 0 }.toByteArray()
        return if (raw[0].toInt() and 0x80 != 0) byteArrayOf(0) + raw else raw
    }

    /** 读取一个 TLV，返回 (tag, body, nextOffset)；数据不足返回 null。 */
    fun readTlv(data: ByteArray, offset: Int): Triple<Int, ByteArray, Int>? {
        if (offset >= data.size) return null
        val tag = data[offset].toInt() and 0xff
        val decoded = decodeLength(data, offset + 1) ?: return null
        val (length, lengthBytes) = decoded
        val start = offset + 1 + lengthBytes
        val end = start + length
        if (end > data.size) return null
        return Triple(tag, data.copyOfRange(start, end), end)
    }

    /** 解码长度字段，返回 (length, 该字段占用字节数)。 */
    fun decodeLength(data: ByteArray, offset: Int): Pair<Int, Int>? {
        if (offset >= data.size) return null
        val first = data[offset].toInt() and 0xff
        if (first < 0x80) return first to 1
        val count = first and 0x7f
        if (count == 0 || count > 4 || offset + count >= data.size + 1) return null
        var length = 0
        for (index in 1..count) {
            if (offset + index >= data.size) return null
            length = (length shl 8) or (data[offset + index].toInt() and 0xff)
        }
        return length to (1 + count)
    }

    /** 在 TLV 序列里按标签查找第一个匹配项。 */
    fun find(data: ByteArray, tag: Int): ByteArray? {
        var offset = 0
        while (offset < data.size) {
            val item = readTlv(data, offset) ?: return null
            if (item.first == tag) return item.second
            offset = item.third
        }
        return null
    }
}
