package site.addzero.iot.dlt645

import site.addzero.iot.device.DeviceConnection
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

internal class Dlt645Settings(connection: DeviceConnection) {
    private val uri = URI.create(connection.connectionString.removePrefix("dlt645:"))
    val host: String
    val port: Int
    val meterAddress: ByteArray
    val timeoutMillis = connection.timeoutMillis

    init {
        require(connection.driverId == null || connection.driverId == "dlt645") { "驱动与连接协议不匹配" }
        require(connection.connectionString.startsWith("dlt645:") && uri.scheme == "tcp" && uri.host != null) {
            "连接须为 dlt645:tcp://主机:端口?meter-address=十二位表地址"
        }
        require(uri.rawUserInfo == null && uri.rawFragment == null && uri.path.isNullOrEmpty()) {
            "连接不能包含凭据、路径或片段"
        }
        host = uri.host
        port = if (uri.port == -1) 37120 else uri.port
        require(port in 1..65535) { "远端端口不合法" }
        val entries = uri.rawQuery.orEmpty().split('&').filter(String::isNotEmpty).map { parameter ->
            val key = URLDecoder.decode(parameter.substringBefore('='), StandardCharsets.UTF_8)
            val value = URLDecoder.decode(parameter.substringAfter('=', ""), StandardCharsets.UTF_8)
            key to value
        }
        require(entries.size == 1 && entries.single().first == "meter-address") { "连接必须且只能配置 meter-address" }
        val address = entries.single().second
        require(Regex("[0-9]{12}").matches(address) && address != "999999999999") { "必须使用十二位十进制单表地址，不能使用广播或通配地址" }
        meterAddress = address.chunked(2).map { it.toInt(16).toByte() }.reversed().toByteArray()
    }
}
