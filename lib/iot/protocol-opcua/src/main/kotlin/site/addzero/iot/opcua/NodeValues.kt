package site.addzero.iot.opcua

import org.eclipse.milo.opcua.stack.core.types.builtin.unsigned.Unsigned
import org.eclipse.milo.opcua.stack.core.types.builtin.unsigned.UByte as NativeByte
import org.eclipse.milo.opcua.stack.core.types.builtin.unsigned.UShort as NativeShort
import org.eclipse.milo.opcua.stack.core.types.builtin.unsigned.UInteger as NativeInt
import org.eclipse.milo.opcua.stack.core.types.builtin.unsigned.ULong as NativeLong

internal fun org.eclipse.milo.opcua.stack.core.types.builtin.StatusCode?.quality(): String = when {
    this == null || isGood -> "OK"
    else -> toString()
}

internal fun Any?.neutral(): Any? = when (this) {
    null, is String, is Boolean, is Byte, is Short, is Int, is Long, is Float, is Double -> this
    is Array<*> -> map { it.neutral() }
    is ByteArray -> map { it.toInt() and 255 }
    is Number -> toString().toLongOrNull() ?: toString()
    else -> toString()
}

internal fun Any.asNative(previous: Any?): Any {
    if (this is List<*> && previous != null && previous.javaClass.isArray) {
        val size = java.lang.reflect.Array.getLength(previous)
        require(size > 0 || isEmpty()) { "空数组节点无法推断元素类型" }
        val target = java.lang.reflect.Array.newInstance(previous.javaClass.componentType, this.size)
        forEachIndexed { index, value ->
            java.lang.reflect.Array.set(target, index, requireNotNull(value).asNative(java.lang.reflect.Array.get(previous, minOf(index, size - 1))))
        }
        return target
    }
    if (this !is Number) return this
    return when (previous) {
        is NativeByte -> Unsigned.ubyte(toString().toBigDecimal().intValueExact())
        is NativeShort -> Unsigned.ushort(toString().toBigDecimal().intValueExact())
        is NativeInt -> Unsigned.uint(toString().toBigDecimal().longValueExact())
        is NativeLong -> Unsigned.ulong(toString().toBigDecimal().toBigIntegerExact())
        is Double -> toDouble().also { require(it.isFinite()) { "数值不是有限数" } }
        is Float -> toFloat().also { require(it.isFinite()) { "数值超出浮点范围" } }
        is Byte, is Short, is Int, is Long -> {
            val number = try { toString().toBigDecimal().longValueExact() } catch (_: ArithmeticException) { throw IllegalArgumentException("整数节点不能写入小数或超出范围的数值") }
            when (previous) {
                is Byte -> { require(number in Byte.MIN_VALUE..Byte.MAX_VALUE) { "数值超出字节范围" }; number.toByte() }
                is Short -> { require(number in Short.MIN_VALUE..Short.MAX_VALUE) { "数值超出短整型范围" }; number.toShort() }
                is Int -> { require(number in Int.MIN_VALUE..Int.MAX_VALUE) { "数值超出整型范围" }; number.toInt() }
                else -> number
            }
        }
        else -> this
    }
}
