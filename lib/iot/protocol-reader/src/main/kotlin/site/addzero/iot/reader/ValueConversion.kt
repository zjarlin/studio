package site.addzero.iot.reader

import org.apache.plc4x.java.api.value.PlcValue
import org.apache.plc4x.java.api.types.PlcValueType

internal fun PlcValue.neutralValue(): Any? = when (plcValueType) {
    PlcValueType.NULL -> null
    PlcValueType.List -> list.map { it.neutralValue() }
    PlcValueType.Struct -> struct.mapValues { it.value.neutralValue() }
    else -> when (val value = getObject()) {
        null -> null
        is Number, is Boolean, is String -> value
        is ByteArray -> value.map { it.toInt() and 255 }
        else -> value.toString()
    }
}

// SDK 将 IEC104 的质量位存进值元数据，响应码 OK 不能覆盖无效、陈旧或替代数据。
internal fun PlcValue.subscriptionQuality(): String = when {
    metadataFlag("invalid") -> "INVALID_DATA"
    metadataFlag("notTopical") -> "STALE_DATA"
    metadataFlag("blocked") -> "BLOCKED"
    metadataFlag("overflow") -> "OUT_OF_RANGE"
    metadataFlag("substituted") -> "SUBSTITUTED"
    else -> "OK"
}

private fun PlcValue.metadataFlag(name: String): Boolean = hasMetaData(name) && getMetaData(name).boolean
