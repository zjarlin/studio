package site.addzero.iot.mtsics

import site.addzero.iot.device.DeviceConnection
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

/** 连接设置：透明 TCP 承载 MT-SICS ASCII 帧，单位为 kg 或 g。 */
internal class MtsicsSettings(connection: DeviceConnection) {
    private val uri = URI.create(connection.connectionString.removePrefix("mtsics:"))
    val host: String
    val port: Int
    val timeoutMillis = connection.timeoutMillis

    init {
        require(connection.driverId == null || connection.driverId == "mtsics") { "驱动与连接协议不匹配" }
        require(connection.connectionString.startsWith("mtsics:") && uri.scheme == "tcp" && uri.host != null) {
            "连接须为 mtsics:tcp://主机:端口"
        }
        require(uri.rawUserInfo == null && uri.rawFragment == null && uri.path.isNullOrEmpty()) {
            "连接不能包含凭据、路径或片段"
        }
        host = uri.host
        port = if (uri.port == -1) 1701 else uri.port
        require(port in 1..65535) { "远端端口不合法" }
        val entries = uri.rawQuery.orEmpty().split('&').filter(String::isNotEmpty).map { parameter ->
            URLDecoder.decode(parameter.substringBefore('='), StandardCharsets.UTF_8) to
                URLDecoder.decode(parameter.substringAfter('=', ""), StandardCharsets.UTF_8)
        }
        require(entries.isEmpty()) { "连接不接受额外参数" }
    }
}
