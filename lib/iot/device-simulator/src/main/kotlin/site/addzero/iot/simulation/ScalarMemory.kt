package site.addzero.iot.simulation

import java.math.BigDecimal
import java.math.BigInteger
import java.nio.ByteBuffer

/** 只映射配置值与 SDK 存储区；协议帧完全由协议库负责。 */
internal object ScalarMemory {
    fun width(kind: String) = when (kind) {
        "BOOL", "SINT", "USINT", "BYTE", "CHAR" -> 1
        "INT", "UINT", "WORD" -> 2
        "DINT", "UDINT", "DWORD", "REAL" -> 4
        "LINT", "ULINT", "LWORD", "LREAL" -> 8
        else -> throw IllegalArgumentException("不支持的数据类型：$kind")
    }

    fun values(value: Any, count: Int): List<Any> {
        val values = if (value is List<*>) value.map { requireNotNull(it) } else listOf(value)
        require(count in 1..500 && values.size == count) { "模拟值数量须与地址一致：$count" }
        return values
    }

    fun put(bytes: ByteArray, offset: Int, bit: Int, kind: String, count: Int, value: Any) {
        values(value, count).forEachIndexed { i, v ->
            if (kind == "BOOL") {
                require(v is Boolean) { "BOOL 点位须使用布尔值" }
                val position = offset + (bit + i) / 8
                val mask = 1 shl ((bit + i) % 8)
                bytes[position] = ((bytes[position].toInt() and mask.inv()) or if (v) mask else 0).toByte()
            } else {
                val b = ByteBuffer.wrap(bytes, offset + i * width(kind), width(kind))
                when (kind) {
                    "REAL", "LREAL" -> {
                        require(v is Number && v.toDouble().isFinite()) { "浮点点位须使用有限数字" }
                        if (kind == "REAL") {
                            require(v.toFloat().isFinite()) { "REAL 数值超出范围" }
                            b.putFloat(v.toFloat())
                        } else b.putDouble(v.toDouble())
                    }
                    "CHAR" -> { require(v is String && v.length == 1 && v[0].code <= 255); b.put(v[0].code.toByte()) }
                    else -> {
                        require(v is Number) { "整数点位须使用整数" }
                        val n = try { BigDecimal(v.toString()).toBigIntegerExact() } catch (_: ArithmeticException) { throw IllegalArgumentException("整数点位须使用整数") }
                        val signed = kind in setOf("SINT", "INT", "DINT", "LINT")
                        val bits = width(kind) * 8
                        val min = if (signed) BigInteger.ONE.shiftLeft(bits - 1).negate() else BigInteger.ZERO
                        val max = BigInteger.ONE.shiftLeft(if (signed) bits - 1 else bits).subtract(BigInteger.ONE)
                        require(n >= min && n <= max) { "$kind 数值超出范围" }
                        when (width(kind)) { 1 -> b.put(n.toByte()); 2 -> b.putShort(n.toShort()); 4 -> b.putInt(n.toInt()); 8 -> b.putLong(n.toLong()) }
                    }
                }
            }
        }
    }

    fun get(bytes: ByteArray, offset: Int, bit: Int, kind: String, count: Int): Any {
        val result = (0 until count).map { i ->
            val b = ByteBuffer.wrap(bytes, offset + if (kind == "BOOL") 0 else i * width(kind), width(kind))
            when (kind) {
                "BOOL" -> bytes[offset + (bit + i) / 8].toInt() and (1 shl ((bit + i) % 8)) != 0
                "SINT" -> b.get().toInt()
                "USINT", "BYTE" -> b.get().toInt() and 255
                "CHAR" -> (b.get().toInt() and 255).toChar().toString()
                "INT" -> b.short.toInt()
                "UINT", "WORD" -> b.short.toInt() and 65535
                "DINT" -> b.int
                "UDINT", "DWORD" -> b.int.toLong() and 0xffffffffL
                "LINT" -> b.long
                "ULINT", "LWORD" -> BigInteger(1, ByteArray(8).also { b.get(it) })
                "REAL" -> b.float
                "LREAL" -> b.double
                else -> error("不支持的数据类型")
            }
        }
        return if (count == 1) result.single() else result
    }
}
