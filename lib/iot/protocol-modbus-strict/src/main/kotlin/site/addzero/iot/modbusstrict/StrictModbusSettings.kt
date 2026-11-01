package site.addzero.iot.modbusstrict

import site.addzero.iot.device.DeviceConnection
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

/** 严格 Modbus TCP 连接设置：只解释主机、端口、Unit ID 与可选的帧形状约束。 */
internal class StrictModbusSettings(connection: DeviceConnection) {
    private val uri = URI.create(connection.connectionString.removePrefix("modbus-strict:"))

    val host: String
    val port: Int
    val unitId: Int
    val timeoutMillis = connection.timeoutMillis

    /** 每次请求最多读取的寄存器数；调小可让响应帧长度避开同网段其他主站的帧形状。 */
    val maxRegistersPerRequest: Int

    /** 每次请求最多读取的离散输入位数。 */
    val maxBitsPerRequest: Int

    /** 单点读失败时在同一请求内允许的重试次数，用于跳过被广播污染的事务号。 */
    val retries: Int

    /**
     * 必须回避的响应字节数。
     *
     * 透明网桥会把同网段其它主站的响应广播过来，并把它套上本连接最近一次请求的事务号；
     * 事务号被改写后，唯一还能区分归属的就是「功能码 + 字节数」。若本连接某个请求的期望
     * 字节数恰好等于邻居的帧形状（例如邻居轮询 12 个寄存器就是 24 字节），两者将无法区分，
     * 于是别人的数据会被当成自己的读数。把这些字节数列在 `avoid-byte-counts` 里，驱动会把
     * 请求拆小到不再撞车为止。
     */
    val avoidByteCounts: Set<Int>

    init {
        require(connection.driverId == null || connection.driverId == "modbus-strict") {
            "驱动与连接协议不匹配"
        }
        require(connection.connectionString.startsWith("modbus-strict:") && uri.host != null) {
            "连接须为 modbus-strict:tcp://主机:端口"
        }
        require(uri.scheme.equals("tcp", ignoreCase = true)) { "严格 Modbus 只支持 tcp 传输" }
        require(uri.rawUserInfo == null && uri.rawFragment == null && uri.path.isNullOrEmpty()) {
            "连接不能包含凭据、路径或片段"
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
        require(options.keys.all { it in ALLOWED_OPTIONS }) {
            "连接只支持 ${ALLOWED_OPTIONS.joinToString("、")} 参数"
        }
        unitId = options["unit-id"]?.let { it.toIntOrNull() ?: throw IllegalArgumentException("unit-id 必须是整数") } ?: 1
        require(unitId in 0..255) { "unit-id 须在 0 至 255 之间" }
        maxRegistersPerRequest = options["max-registers-per-request"]?.let {
            it.toIntOrNull() ?: throw IllegalArgumentException("max-registers-per-request 必须是整数")
        } ?: 125
        require(maxRegistersPerRequest in 1..125) { "max-registers-per-request 须在 1 至 125 之间" }
        maxBitsPerRequest = options["max-bits-per-request"]?.let {
            it.toIntOrNull() ?: throw IllegalArgumentException("max-bits-per-request 必须是整数")
        } ?: 2000
        require(maxBitsPerRequest in 1..2000) { "max-bits-per-request 须在 1 至 2000 之间" }
        retries = options["retries"]?.let { it.toIntOrNull() ?: throw IllegalArgumentException("retries 必须是整数") } ?: 3
        require(retries in 1..10) { "retries 须在 1 至 10 之间" }
        avoidByteCounts = options["avoid-byte-counts"].orEmpty().split(',')
            .map(String::trim).filter(String::isNotEmpty)
            .map { it.toIntOrNull() ?: throw IllegalArgumentException("avoid-byte-counts 必须是逗号分隔的整数") }
            .toSet()
        require(avoidByteCounts.all { it in 1..250 }) { "avoid-byte-counts 的每一项须在 1 至 250 之间" }
    }

    private companion object {
        val ALLOWED_OPTIONS = setOf(
            "unit-id", "max-registers-per-request", "max-bits-per-request", "retries", "avoid-byte-counts",
        )
    }
}
