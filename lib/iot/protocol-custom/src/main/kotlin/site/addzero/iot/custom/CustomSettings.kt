package site.addzero.iot.custom

import site.addzero.iot.device.DeviceConnection
import java.net.URI
import java.net.URLDecoder
import java.nio.ByteOrder
import java.nio.charset.StandardCharsets

/** 连接设置：自定义帧的传输、帧定界方式与请求字节。 */
internal class CustomSettings(connection: DeviceConnection) {
    private val uri = URI.create(connection.connectionString.removePrefix("custom:"))
    val transport: String
    val host: String
    val port: Int
    val frameMode: String
    val delimiter: ByteArray
    val request: ByteArray
    val byteOrder: ByteOrder
    val timeoutMillis = connection.timeoutMillis

    init {
        require(connection.driverId == null || connection.driverId in setOf("custom-tcp", "custom-udp")) {
            "驱动与连接协议不匹配"
        }
        require(connection.connectionString.startsWith("custom:") && uri.host != null) {
            "连接须为 custom:tcp://主机:端口 或 custom:udp://主机:端口"
        }
        transport = uri.scheme.lowercase()
        require(transport == "tcp" || transport == "udp") { "自定义帧传输只支持 tcp 或 udp" }
        require(uri.rawUserInfo == null && uri.rawFragment == null && uri.path.isNullOrEmpty()) {
            "连接不能包含凭据、路径或片段"
        }
        require(connection.driverId == null || connection.driverId == "custom-$transport") {
            "驱动与传输不一致：$transport"
        }
        host = uri.host
        port = uri.port
        require(port in 1..65535) { "远端端口必须显式指定且合法" }
        val entries = uri.rawQuery.orEmpty().split('&').filter(String::isNotEmpty).map { parameter ->
            URLDecoder.decode(parameter.substringBefore('='), StandardCharsets.UTF_8) to
                URLDecoder.decode(parameter.substringAfter('=', ""), StandardCharsets.UTF_8)
        }
        val options = entries.toMap()
        require(entries.map { it.first }.distinct().size == entries.size) { "连接参数不能重复" }
        require(options.keys.all { it in setOf("frame-mode", "delimiter", "request", "byte-order") }) {
            "连接只支持 frame-mode、delimiter、request 与 byte-order 参数"
        }
        frameMode = options["frame-mode"] ?: "raw"
        require(frameMode in setOf("raw", "delimiter")) { "frame-mode 只支持 raw 或 delimiter" }
        delimiter = when (frameMode) {
            "delimiter" -> {
                val text = options["delimiter"] ?: throw IllegalArgumentException("delimiter 模式必须提供 delimiter")
                parseHex(text, "delimiter")
            }
            else -> ByteArray(0)
        }
        request = parseHex(options["request"] ?: "00", "request")
        require(request.isNotEmpty()) { "request 不能为空" }
        byteOrder = when (options["byte-order"] ?: "big-endian") {
            "big-endian" -> ByteOrder.BIG_ENDIAN
            "little-endian" -> ByteOrder.LITTLE_ENDIAN
            else -> throw IllegalArgumentException("byte-order 只支持 big-endian 或 little-endian")
        }
    }

    private fun parseHex(text: String, name: String): ByteArray {
        val compact = text.replace(" ", "").replace("-", "").replace(":", "")
        require(compact.isNotEmpty() && compact.length % 2 == 0) { "$name 必须是偶数长度的十六进制串" }
        require(compact.all { it.isDigit() || it.lowercaseChar() in 'a'..'f' }) { "$name 含非法十六进制字符" }
        return ByteArray(compact.length / 2) { index ->
            compact.substring(index * 2, index * 2 + 2).toInt(16).toByte()
        }
    }
}
