package site.addzero.iot.http

import site.addzero.iot.device.*
import java.net.URI

/** HTTP 文档采集复用标准 HTTP、JSON Pointer 和 XML 解析，不承载设备业务或调度。 */
object HttpDeviceClients {
    fun create(): DeviceClient = HttpDeviceClient()
}

internal class HttpDeviceClient : DeviceClient {
    override fun protocols() = listOf(
        DeviceProtocol("http-json", "HTTP JSON", "http-json", setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
            transports = listOf("http", "https"), defaultTransport = "http",
            connectionExample = "http-json:http://127.0.0.1:8080", addressExample = "/sensor#/temperature"),
        DeviceProtocol("mtconnect", "MTConnect current", "mtconnect", setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
            transports = listOf("http", "https"), defaultTransport = "http",
            connectionExample = "mtconnect:http://127.0.0.1:5000", addressExample = "/current#demo-machine/position:DOUBLE"),
    )

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        val settings = HttpSettings(connection)
        require(addresses.size <= 500 && addresses.map { it.key }.distinct().size == addresses.size) { "点位最多 500 个且属性标识不能重复" }
        addresses.forEach { DocumentAddress.parse(it.address, settings) }
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        validate(connection)
        return HttpDeviceSession(HttpSettings(connection))
    }
}

internal class HttpSettings(connection: DeviceConnection) {
    val mtconnect = connection.connectionString.startsWith("mtconnect:")
    val driver = if (mtconnect) { "mtconnect" } else { "http-json" }
    val endpoint: URI = URI.create(connection.connectionString.removePrefix("$driver:"))
    val timeoutMillis = connection.timeoutMillis

    init {
        require(connection.driverId == null || connection.driverId == driver) { "驱动与连接协议不匹配" }
        require(endpoint.scheme in setOf("http", "https") && endpoint.host != null) { "连接须为 HTTP 或 HTTPS 地址" }
        require(endpoint.rawUserInfo == null && endpoint.rawFragment == null) { "连接地址不能携带用户凭据或片段" }
    }
}
