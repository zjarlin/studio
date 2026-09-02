package site.addzero.platform.lowcode

import java.time.LocalDate
import java.time.LocalDateTime

/** 将 HTTP 文本参数转换为低代码契约声明的标量值。 */
fun String.toLowcodeArgument(type: String, format: String? = null): Any = when {
    type == "integer" && format == "int64" -> toLong()
    type == "integer" -> toInt()
    type == "number" -> toDouble()
    type == "boolean" -> toBooleanStrict()
    type == "string" && format == "date" -> LocalDate.parse(this)
    type == "string" && format == "date-time" -> LocalDateTime.parse(this)
    else -> this
}
