package site.addzero.iot.simulation.nodes

import org.eclipse.milo.opcua.stack.core.OpcUaDataType
import org.eclipse.milo.opcua.stack.core.NodeIds
import org.eclipse.milo.opcua.stack.core.types.builtin.NodeId
import org.eclipse.milo.opcua.stack.core.types.builtin.unsigned.Unsigned.*
import site.addzero.iot.simulation.SimulationPoint

internal class NodeValue(private val point: SimulationPoint) {
    val kind = point.dataType ?: inferType(if (point.value is List<*>) (point.value as List<*>).first()!! else point.value)
    val typeId: NodeId = OpcUaDataType.valueOf(kind).nodeId
    fun convert(value: Any): Any {
        require((value is List<*>) == (point.value is List<*>)) { "须保持节点数组形状" }
        if (value !is List<*>) return scalar(value)
        require(value.size == (point.value as List<*>).size && value.isNotEmpty()) { "须保持节点数组长度" }
        val values = value.map { scalar(requireNotNull(it)) }
        val array = java.lang.reflect.Array.newInstance(values.first().javaClass, values.size)
        values.forEachIndexed { i, item -> java.lang.reflect.Array.set(array, i, item) }
        return array
    }
    private fun scalar(value: Any): Any = when (kind) {
        "Boolean" -> { require(value is Boolean); value }
        "String" -> { require(value is String && value.length <= 4096); value }
        "Float" -> { require(value is Number && value.toFloat().isFinite()); value.toFloat() }
        "Double" -> { require(value is Number && value.toDouble().isFinite()); value.toDouble() }
        else -> {
            require(value is Number)
            try {
                val n = value.toString().toBigDecimal().toBigIntegerExact()
                when (kind) {
                    "SByte" -> n.byteValueExact()
                    "Byte" -> ubyte(n.intValueExact())
                    "Int16" -> n.shortValueExact()
                    "UInt16" -> ushort(n.intValueExact())
                    "Int32" -> n.intValueExact()
                    "UInt32" -> uint(n.longValueExact())
                    "Int64" -> n.longValueExact()
                    "UInt64" -> ulong(n)
                    else -> error("不支持的节点类型：$kind")
                }
            } catch (_: ArithmeticException) { throw IllegalArgumentException("$kind 数值超出范围") }
        }
    }
}

internal fun inferType(value: Any): String = when (value) {
    is Boolean -> "Boolean"; is String -> "String"; is Float, is Double -> "Double"; else -> "Int64"
}

internal fun neutral(value: Any): Any = when {
    value.javaClass.isArray -> (0 until java.lang.reflect.Array.getLength(value)).map { neutral(java.lang.reflect.Array.get(value, it)) }
    value is org.eclipse.milo.opcua.stack.core.types.builtin.unsigned.UNumber -> value.toString().toBigInteger()
    else -> value
}
