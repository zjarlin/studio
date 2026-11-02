package site.addzero.iot.bacnet

import com.serotonin.bacnet4j.type.Encodable
import com.serotonin.bacnet4j.type.enumerated.BinaryPV
import com.serotonin.bacnet4j.type.primitive.BitString
import com.serotonin.bacnet4j.type.primitive.Boolean as BacnetBoolean
import com.serotonin.bacnet4j.type.primitive.CharacterString
import com.serotonin.bacnet4j.type.primitive.Double as BacnetDouble
import com.serotonin.bacnet4j.type.primitive.Enumerated
import com.serotonin.bacnet4j.type.primitive.ObjectIdentifier
import com.serotonin.bacnet4j.type.primitive.Real
import com.serotonin.bacnet4j.type.primitive.SignedInteger
import com.serotonin.bacnet4j.type.primitive.UnsignedInteger

internal fun Encodable.toDeviceValue(): Any = when (this) {
    is BinaryPV -> when (intValue()) {
        0 -> false
        1 -> true
        else -> throw IllegalArgumentException("BACnet 二态值不合法")
    }
    is BacnetBoolean -> booleanValue()
    is Real -> floatValue().toDouble().also { require(it.isFinite()) { "BACnet 返回非有限数值" } }
    is BacnetDouble -> doubleValue().also { require(it.isFinite()) { "BACnet 返回非有限数值" } }
    is SignedInteger -> try {
        bigIntegerValue().longValueExact()
    } catch (_: ArithmeticException) {
        throw IllegalArgumentException("BACnet 整数超出 64 位有符号数范围")
    }
    is UnsignedInteger -> try {
        bigIntegerValue().longValueExact()
    } catch (_: ArithmeticException) {
        throw IllegalArgumentException("BACnet 整数超出 64 位有符号数范围")
    }
    is Enumerated -> intValue()
    is CharacterString -> value
    is BitString -> value.toList()
    is ObjectIdentifier -> "${objectType.intValue()}:$instanceNumber"
    else -> throw IllegalArgumentException("不支持或为空的 BACnet 属性值：${javaClass.simpleName}")
}
