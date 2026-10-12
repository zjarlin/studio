package site.addzero.iot.mewtocol

/**
 * MEWTOCOL-COM ASCII 帧编解码。
 *
 * 帧格式（CR = 0x0D 结束）：
 *  请求  % <站号:2 位十进制> # <命令体> <BCC:2 位十六进制> CR
 *  成功  % <站号:2 位十进制> $ <命令:2> <数据> <BCC:2 位十六进制> CR
 *  失败  % <站号:2 位十进制> ! <错误码:2 位十六进制> <BCC:2 位十六进制> CR
 * BCC 为从 '%' 起、到校验位之前的全部 ASCII 字符异或。
 * 字数据在线上为低字节在前；响应只回显命令前两个字符（RCS/RCC 回 RC，WCS/WCC 回 WC）。
 */
internal object MewtocolFrame {
    const val TERMINATOR = '\r'

    /** 单帧允许的最大字数；MEWTOCOL 帧长上限 118 字符，留出 8 字符帧头与校验余量。 */
    const val MAX_WORDS_PER_REQUEST = 27

    /** 组装请求帧；站号必须是 1 到 99 的十进制值。 */
    fun encode(station: Int, body: String): ByteArray {
        require(station in 1..99) { "MEWTOCOL 站号必须在 1 到 99 之间" }
        val payload = "%" + station.toString().padStart(2, '0') + "#" + body
        return (payload + bcc(payload) + TERMINATOR).toByteArray(Charsets.US_ASCII)
    }

    /** 计算 BCC：调用方必须传入包含首个 '%' 的完整载荷。 */
    fun bcc(text: String): String {
        var accumulator = 0
        text.forEach { accumulator = accumulator xor it.code }
        return accumulator.toString(16).uppercase().padStart(2, '0')
    }

    /** 解析后的响应；成功时 [error] 为空，失败时 [command] 为空。 */
    internal data class Response(
        val station: Int,
        val command: String?,
        val error: String?,
        val data: String,
    )

    /** 解析响应帧；BCC、站号与标记不合法时抛出异常，由上层关闭会话并重连。 */
    fun decode(raw: String): Response {
        val text = raw.trimEnd(TERMINATOR)
        require(text.length >= 7 && text.startsWith("%")) { "MEWTOCOL 响应帧过短或缺少起始符" }
        val given = text.takeLast(2)
        val core = text.dropLast(2)
        require(bcc(core) == given) { "MEWTOCOL 响应 BCC 校验失败" }
        val station = core.substring(1, 3).toIntOrNull() ?: throw IllegalArgumentException("MEWTOCOL 响应站号无效")
        return when (val marker = core[3]) {
            '$' -> Response(station, core.substring(4, 6), null, core.substring(6))
            '!' -> {
                val error = core.substring(4)
                require(error.length == 2) { "MEWTOCOL 错误响应必须包含两位错误码" }
                Response(station, null, error, "")
            }
            else -> throw IllegalArgumentException("MEWTOCOL 响应标记无效：$marker")
        }
    }

    /** 线上四个十六进制字符还原为 16 位字：低字节在前。 */
    fun wordFromWire(text: String): Int {
        require(text.length == 4) { "MEWTOCOL 字必须为四个十六进制字符" }
        return try {
            text.substring(2, 4).plus(text.substring(0, 2)).toInt(16)
        } catch (_: NumberFormatException) {
            throw IllegalArgumentException("MEWTOCOL 字包含非法十六进制字符")
        }
    }
}
