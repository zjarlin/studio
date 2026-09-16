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
