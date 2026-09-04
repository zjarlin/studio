package site.addzero.platform.crud.entity.assist

import com.fasterxml.jackson.annotation.JsonValue
import org.babyfish.jimmer.meta.ImmutableProp
import site.addzero.platform.core.ValidationException
import java.math.BigDecimal
import java.math.BigInteger
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.util.UUID

internal fun String.convertTo(prop: ImmutableProp): Any {
    val targetType = prop.returnClass.toWrapperType()
    return runCatching {
        when (targetType) {
            String::class.java -> this
            Long::class.javaObjectType -> toLong()
            Int::class.javaObjectType -> toInt()
            Short::class.javaObjectType -> toShort()
            Byte::class.javaObjectType -> toByte()
            Double::class.javaObjectType -> toDouble()
            Float::class.javaObjectType -> toFloat()
            Boolean::class.javaObjectType -> toBooleanStrict()
            BigDecimal::class.java -> toBigDecimal()
            BigInteger::class.java -> toBigInteger()
            LocalDate::class.java -> LocalDate.parse(this)
            LocalDateTime::class.java -> parseLocalDateTime()
            OffsetDateTime::class.java -> OffsetDateTime.parse(this)
            Instant::class.java -> Instant.parse(this)
            UUID::class.java -> UUID.fromString(this)
            else -> if (targetType.isEnum) {
                targetType.parseEnumValue(this)
            } else {
                throw IllegalArgumentException("不支持的类型 ${targetType.name}")
            }
        }
    }.getOrElse { throw ValidationException("请求参数 ${prop.name} 格式错误") }
}

@Suppress("UNCHECKED_CAST")
internal fun String.convertComparable(prop: ImmutableProp): Comparable<Any> =
    convertTo(prop) as? Comparable<Any>
        ?: throw ValidationException("请求参数 ${prop.name} 不支持大小比较")

private fun Class<*>.parseEnumValue(rawValue: String): Any {
    enumConstants.firstOrNull { constant -> (constant as Enum<*>).name == rawValue }
        ?.let { return it }
    val jsonValueMethod = methods.singleOrNull { method ->
        method.parameterCount == 0 && method.isAnnotationPresent(JsonValue::class.java)
    }
    if (jsonValueMethod != null) {
        enumConstants.firstOrNull { constant -> jsonValueMethod.invoke(constant)?.toString() == rawValue }
            ?.let { return it }
    }
    throw IllegalArgumentException("枚举值无效: $rawValue")
}

private fun String.parseLocalDateTime(): LocalDateTime = runCatching { LocalDateTime.parse(this) }
    .recoverCatching { LocalDateTime.parse(this, LEGACY_DATE_TIME_FORMATTER) }
    .getOrThrow()

private fun Class<*>.toWrapperType(): Class<*> = when (this) {
    Long::class.javaPrimitiveType -> Long::class.javaObjectType
    Int::class.javaPrimitiveType -> Int::class.javaObjectType
    Short::class.javaPrimitiveType -> Short::class.javaObjectType
    Byte::class.javaPrimitiveType -> Byte::class.javaObjectType
    Double::class.javaPrimitiveType -> Double::class.javaObjectType
    Float::class.javaPrimitiveType -> Float::class.javaObjectType
    Boolean::class.javaPrimitiveType -> Boolean::class.javaObjectType
    else -> this
}

private val LEGACY_DATE_TIME_FORMATTER: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
