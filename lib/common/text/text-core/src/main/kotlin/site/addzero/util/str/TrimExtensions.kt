package site.addzero.util.str

/** 去除首尾空白，空值或全空白内容返回 null。 */
fun String?.optionalTrim(): String? = this?.trim()?.takeIf(String::isNotEmpty)
