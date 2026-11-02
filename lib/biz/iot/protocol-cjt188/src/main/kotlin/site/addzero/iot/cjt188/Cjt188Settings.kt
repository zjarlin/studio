package site.addzero.iot.cjt188

import site.addzero.iot.device.DeviceConnection
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

internal class Cjt188Settings(connection: DeviceConnection) {
    private val uri = URI.create(connection.connectionString.removePrefix("cjt188:"))
    val host: String
    val port: Int
    val wireAddress: String
    val meterType: Int
    val timeoutMillis = connection.timeoutMillis

    init {
        require(connection.driverId == null || connection.driverId == "cjt188") { "驱动与连接协议不匹配" }
        require(connection.connectionString.startsWith("cjt188:") && uri.scheme == "tcp" && uri.host != null) {
            "连接须为 cjt188:tcp://主机:端口?meter-address=十四位表地址&meter-type=16"
        }
        require(uri.rawUserInfo == null && uri.rawFragment == null && uri.path.isNullOrEmpty()) {
            "连接不能包含凭据、路径或片段"
        }
        host = uri.host
        port = if (uri.port == -1) 37121 else uri.port
        require(port in 1..65535) { "远端端口不合法" }
        val entries = uri.rawQuery.orEmpty().split('&').filter(String::isNotEmpty).map { parameter ->
            val key = URLDecoder.decode(parameter.substringBefore('='), StandardCharsets.UTF_8)
            val value = URLDecoder.decode(parameter.substringAfter('=', ""), StandardCharsets.UTF_8)
            key to value
        }
        require(entries.size == 2 && entries.map { it.first }.toSet() == setOf("meter-address", "meter-type")) {
            "连接必须且只能配置 meter-address 和 meter-type"
        }
        val options = entries.toMap()
        val address = options.getValue("meter-address")
        require(Regex("[0-9]{14}").matches(address) && address != "99999999999999") {
            "必须使用十四位十进制单表地址，不能使用广播或通配地址"
        }
        // 第三方核心库以线上字节顺序表示地址，公共配置仍使用正常表号。
        wireAddress = address.chunked(2).reversed().joinToString("")
        meterType = options.getValue("meter-type").toIntOrNull() ?: throw IllegalArgumentException("仪表类型必须是十进制整数")
        require(meterType in setOf(0x10, 0x11, 0x12, 0x13, 0x30)) { "当前支持水表和燃气表的当前数据块" }
    }
}
