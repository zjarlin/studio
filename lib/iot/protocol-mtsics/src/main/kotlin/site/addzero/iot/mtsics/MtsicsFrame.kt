package site.addzero.iot.mtsics

/**
 * MT-SICS 响应解析。
 *
 * 称重响应：`<命令> <S|D> <10 字符右对齐重量> <单位>`，以 CRLF 结束；
 * S 表示稳定、D 表示动态。超载为 `<命令> +`、欠载为 `<命令> -`；
 * 语法错误为 `ES`；执行类命令回 `A`（已执行）或 `I`（拒绝）。
 *
 * 帧格式与三个独立实现交叉核对：Atlantis-Software/mt-sics（MIT，Node.js 客户端）、
 * bas-dehaan/MT-SICS（Apache-2.0，Go）、mdcurt/mt-sics-emulator（MIT，服务端模拟器）。
 */
internal object MtsicsFrame {
    const val TERMINATOR = "\r\n"

    /** 一条已解析的响应；[value] 仅当成功返回重量时非空。 */
    internal data class Response(
        val command: String,
        val status: String?,
        val value: Double?,
        val unit: String?,
        val overrange: Boolean,
        val underrange: Boolean,
        val acknowledged: Boolean,
        val rejected: Boolean,
        val syntaxError: Boolean,
        val raw: String,
    ) {
        val stable: Boolean? get() = when (status) {
            "S" -> true
            "D" -> false
            else -> null
        }
    }

    /** 解析一行响应；必须含 CRLF 结尾，否则视为不完整帧。 */
    fun decode(raw: String): Response {
        require(raw.endsWith(TERMINATOR)) { "MT-SICS 响应必须以 CRLF 结束" }
        val text = raw.removeSuffix(TERMINATOR).trim()
        if (text == "ES") {
            return Response("ES", null, null, null, false, false, false, false, true, raw)
        }
        require(text.isNotEmpty()) { "MT-SICS 响应为空" }
        val tokens = text.split(Regex("\\s+"))
        val command = tokens.first()
        val rest = tokens.drop(1)
        if (rest.isEmpty()) {
            throw IllegalArgumentException("MT-SICS 响应缺少状态字段：$text")
        }
        when (val status = rest.first()) {
            "+" -> return Response(command, status, null, null, true, false, false, false, false, raw)
            "-" -> return Response(command, status, null, null, false, true, false, false, false, raw)
            "A" -> return Response(command, status, null, null, false, false, true, false, false, raw)
            "I" -> return Response(command, status, null, null, false, false, false, true, false, raw)
            "S", "D" -> {
                require(rest.size >= 2) { "MT-SICS 称重响应缺少重量字段：$text" }
                val value = rest[1].toDoubleOrNull()
                    ?: throw IllegalArgumentException("MT-SICS 重量不是数字：${rest[1]}")
                require(value.isFinite()) { "MT-SICS 重量不是有限数" }
                val unit = rest.getOrNull(2)
                return Response(command, status, value, unit, false, false, false, false, false, raw)
            }
            else -> throw IllegalArgumentException("MT-SICS 状态字段无效：$status")
        }
    }

    /** 单次重量查询的命令：SI 立即返回，S 等待稳定（本实现按当前读数返回）。 */
    fun weightCommand(address: String): String = when (address.uppercase()) {
        "SI" -> "SI"
        "S" -> "S"
        else -> throw IllegalArgumentException("点位地址须为 SI 或 S")
    }
}
