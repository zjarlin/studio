package site.addzero.iot.mewtocol

import site.addzero.iot.device.DeviceConnection
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

/** 连接设置：透明 TCP 上的 MEWTOCOL-COM ASCII 帧，站号 1 到 99。 */
internal class MewtocolSettings(connection: DeviceConnection) {
    private val uri = URI.create(connection.connectionString.removePrefix("mewtocol:"))
    val host: String
    val port: Int
    val station: Int
    val timeoutMillis = connection.timeoutMillis

    init {
        require(connection.driverId == null || connection.driverId == "mewtocol") { "驱动与连接协议不匹配" }
        require(connection.connectionString.startsWith("mewtocol:") && uri.scheme == "tcp" && uri.host != null) {
            "连接须为 mewtocol:tcp://主机:端口?station=站号"
        }
        require(uri.rawUserInfo == null && uri.rawFragment == null && uri.path.isNullOrEmpty()) {
            "连接不能包含凭据、路径或片段"
        }
        host = uri.host
        port = if (uri.port == -1) 2049 else uri.port
        require(port in 1..65535) { "远端端口不合法" }
        val entries = uri.rawQuery.orEmpty().split('&').filter(String::isNotEmpty).map { parameter ->
            val key = URLDecoder.decode(parameter.substringBefore('='), StandardCharsets.UTF_8)
            val value = URLDecoder.decode(parameter.substringAfter('=', ""), StandardCharsets.UTF_8)
            key to value
        }
        require(entries.size == 1 && entries.single().first == "station") { "连接必须且只能配置 station" }
        station = entries.single().second.toIntOrNull()
            ?: throw IllegalArgumentException("MEWTOCOL 站号必须是十进制整数")
        require(station in 1..99) { "MEWTOCOL 站号必须在 1 到 99 之间，不支持 EE 广播" }
    }
}
