package site.addzero.iot.iec61850

import site.addzero.iot.device.DeviceConnection
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

/** 连接设置：MMS over ISO-on-TCP（RFC1006），默认端口 102。 */
internal class Iec61850Settings(connection: DeviceConnection) {
    private val uri = URI.create(connection.connectionString.removePrefix("iec61850:"))
    val host: String
    val port: Int
    /** 客户端侧会话/表示选择子，需与目标 IED 约定一致；默认 1。 */
    val sessionSelector: Int
    val timeoutMillis = connection.timeoutMillis

    init {
        require(connection.driverId == null || connection.driverId == "iec61850") { "驱动与连接协议不匹配" }
        require(connection.connectionString.startsWith("iec61850:") && uri.scheme == "tcp" && uri.host != null) {
            "连接须为 iec61850:tcp://主机:端口"
        }
        require(uri.rawUserInfo == null && uri.rawFragment == null && uri.path.isNullOrEmpty()) {
            "连接不能包含凭据、路径或片段"
        }
        host = uri.host
        port = if (uri.port == -1) 102 else uri.port
        require(port in 1..65535) { "远端端口不合法" }
        val entries = uri.rawQuery.orEmpty().split('&').filter(String::isNotEmpty).map { parameter ->
            URLDecoder.decode(parameter.substringBefore('='), StandardCharsets.UTF_8) to
                URLDecoder.decode(parameter.substringAfter('=', ""), StandardCharsets.UTF_8)
        }
        require(entries.map { it.first }.distinct().size == entries.size) { "连接参数不能重复" }
        require(entries.all { it.first == "session-selector" }) { "连接只支持 session-selector 参数" }
        val selectorText = entries.firstOrNull { it.first == "session-selector" }?.second
        sessionSelector = selectorText?.toIntOrNull() ?: 1
        require(sessionSelector in 1..65535) { "session-selector 必须在 1 到 65535 之间" }
    }
}
