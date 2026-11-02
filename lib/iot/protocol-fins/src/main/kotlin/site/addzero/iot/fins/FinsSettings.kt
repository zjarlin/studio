package site.addzero.iot.fins

import site.addzero.iot.device.DeviceConnection
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

internal class FinsSettings(connection: DeviceConnection) {
    private val uri = URI.create(connection.connectionString.removePrefix("fins:"))
    val transport: String
    val host: String
    val port: Int
    val sourceNode: Int
    val destinationNode: Int?
    val lowWordFirst: Boolean
    val timeoutMillis = connection.timeoutMillis

    init {
        require(connection.driverId == null || connection.driverId == "fins") { "驱动与连接协议不匹配" }
        require(connection.connectionString.startsWith("fins:") && uri.scheme in setOf("tcp", "udp") && uri.host != null) {
            "FINS 连接须为 fins:tcp://主机:端口 或 fins:udp://主机:端口"
        }
        require(uri.rawUserInfo == null && uri.rawFragment == null && uri.path.isNullOrEmpty()) {
            "FINS 连接不能包含凭据、路径或片段"
        }
        transport = uri.scheme
        host = uri.host
        port = if (uri.port == -1) 9600 else uri.port
        require(port in 1..65535) { "远端端口不合法" }
        val entries = uri.rawQuery.orEmpty().split('&').filter(String::isNotEmpty).map { parameter ->
            val key = URLDecoder.decode(parameter.substringBefore('='), StandardCharsets.UTF_8)
            val value = URLDecoder.decode(parameter.substringAfter('=', ""), StandardCharsets.UTF_8)
            key to value
        }
        require(entries.map { it.first }.distinct().size == entries.size) { "FINS 连接参数不能重复" }
        val options = entries.toMap()
        require(options.keys.all { it in setOf("source-node", "destination-node", "word-order") }) {
            "存在不支持的 FINS 连接参数"
        }
        sourceNode = options["source-node"]?.toInt() ?: if (transport == "tcp") 0 else 10
        destinationNode = options["destination-node"]?.toInt() ?: if (transport == "udp") 1 else null
        require(sourceNode in (if (transport == "tcp") 0 else 1)..254) { "源节点号不合法" }
        require(destinationNode == null || destinationNode in 1..254) { "目标节点号不合法" }
        require(sourceNode == 0 || sourceNode != destinationNode) { "源节点与目标节点不能相同" }
        val order = options["word-order"] ?: "high-first"
        require(order in setOf("high-first", "low-first")) { "字序须为 high-first 或 low-first" }
        lowWordFirst = order == "low-first"
    }
}
