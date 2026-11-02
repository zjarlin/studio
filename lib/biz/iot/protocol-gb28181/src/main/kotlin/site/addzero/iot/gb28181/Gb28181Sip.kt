package site.addzero.iot.gb28181

/** 极小的 SIP 报文读写：只覆盖 GB28181 平台侧需要的 REGISTER 挑战/确认与 MANSCDP MESSAGE 往返。 */

/** 一行式解析后的 SIP 消息。头名统一小写，便于大小写不敏感地取值。 */
internal data class SipMessage(
    val startLine: String,
    val headers: Map<String, String>,
    val body: String,
) {
    val method: String get() = startLine.substringBefore(' ').uppercase()
    val isResponse: Boolean get() = startLine.startsWith("SIP/2.0")
    val statusCode: Int
        get() = if (isResponse) startLine.split(' ').getOrNull(1)?.toIntOrNull() ?: 0 else 0
    fun header(name: String): String? = headers[name.lowercase()]

    companion object {
        fun parse(text: String): SipMessage {
            val separator = text.indexOf("\r\n\r\n")
            val head = if (separator < 0) text else text.substring(0, separator)
            val body = if (separator < 0) "" else text.substring(separator + 4)
            val lines = head.split("\r\n")
            val headers = LinkedHashMap<String, String>()
            lines.drop(1).forEach { line ->
                val index = line.indexOf(':')
                if (index > 0) {
                    // 同名头以逗号合并，符合 SIP 折叠规则，避免后者静默覆盖前者。
                    val name = line.substring(0, index).trim().lowercase()
                    val value = line.substring(index + 1).trim()
                    headers[name] = headers[name]?.let { "$it, $value" } ?: value
                }
            }
            return SipMessage(lines.firstOrNull().orEmpty(), headers, body)
        }
    }
}

/** 生成一个 SIP 分支参数；同一事务内复用，这里每次新建。 */
internal fun sipBranch(prefix: String = "z9hG4bK"): String =
    prefix + java.util.UUID.randomUUID().toString().replace("-", "").substring(0, 12)

/** 生成 Call-ID；GB28181 要求全局唯一。 */
internal fun sipCallId(host: String): String =
    java.util.UUID.randomUUID().toString().replace("-", "").substring(0, 16) + "@" + host
