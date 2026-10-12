package site.addzero.iot.gb28181

import site.addzero.iot.device.DeviceConnection
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

/**
 * 连接设置：平台作为上级平台（SIP 服务器）监听 UDP 端口，设备主动向平台 REGISTER。
 *
 * 连接串：`gb28181:udp://<本机绑定地址>:<端口>?server-id=<20位平台编码>&realm=<域>&password=<鉴权口令>`
 * - 主机写平台自己的监听地址（`0.0.0.0` 表示全部接口）。
 * - `server-id` 是平台国标编码，设备 REGISTER 的 Request-URI 必须与之一致。
 * - `realm`/`password` 用于 401 挑战；口令为空时不挑战，直接接受注册（对端为受控仿真设备时使用）。
 */
internal class Gb28181Settings(connection: DeviceConnection) {
    private val uri = URI.create(connection.connectionString.removePrefix("gb28181:"))
    val bindAddress: String
    val port: Int
    val serverId: String
    val realm: String
    val password: String
    val timeoutMillis = connection.timeoutMillis

    init {
        require(connection.driverId == null || connection.driverId == "gb28181") { "驱动与连接协议不匹配" }
        require(connection.connectionString.startsWith("gb28181:") && uri.scheme == "udp" && uri.host != null) {
            "连接须为 gb28181:udp://本机地址:端口"
        }
        require(uri.rawUserInfo == null && uri.rawFragment == null && uri.path.isNullOrEmpty()) {
            "连接不能包含凭据、路径或片段"
        }
        bindAddress = uri.host
        port = if (uri.port == -1) 5060 else uri.port
        require(port in 1..65535) { "SIP 监听端口不合法" }
        val entries = uri.rawQuery.orEmpty().split('&').filter(String::isNotEmpty).map { parameter ->
            URLDecoder.decode(parameter.substringBefore('='), StandardCharsets.UTF_8) to
                URLDecoder.decode(parameter.substringAfter('=', ""), StandardCharsets.UTF_8)
        }
        require(entries.map { it.first }.distinct().size == entries.size) { "连接参数不能重复" }
        val options = entries.toMap()
        require(options.keys.all { it in setOf("server-id", "realm", "password") }) {
            "连接只支持 server-id、realm 与 password 参数"
        }
        serverId = options["server-id"].orEmpty()
        require(SERVER_ID.matches(serverId)) { "server-id 须为 20 位国标编码" }
        realm = options["realm"].orEmpty().ifEmpty { serverId.take(10) }
        password = options["password"].orEmpty()
    }

    /** 是否对 REGISTER 发起 Digest 挑战。 */
    val challenges: Boolean get() = password.isNotEmpty()

    companion object {
        /** GB28181 的 20 位国标编码：中心编码 8 位 + 行业 2 位 + 类型 3 位 + 序号 7 位。 */
        private val SERVER_ID = Regex("^\\d{20}$")
    }
}
