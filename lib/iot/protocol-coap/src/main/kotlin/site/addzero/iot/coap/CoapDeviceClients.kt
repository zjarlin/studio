package site.addzero.iot.coap

import site.addzero.iot.device.*
import tools.jackson.core.JsonPointer
import java.net.URI

/** CoAP 帧、消息确认和 UDP 传输由 Eclipse Californium 实现。 */
object CoapDeviceClients {
    fun create(): DeviceClient = CoapDeviceClient()
}

internal class CoapDeviceClient : DeviceClient {
    override fun protocols() = listOf(DeviceProtocol("coap", "CoAP JSON", "coap",
        setOf(DeviceOperation.READ, DeviceOperation.OBSERVE), transports = listOf("udp"), defaultTransport = "udp",
        connectionExample = "coap://127.0.0.1:5683", addressExample = "/sensor/temperature#/value"))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        val settings = CoapSettings(connection)
        require(addresses.size <= 500 && addresses.map { it.key }.distinct().size == addresses.size) { "点位最多 500 个且属性标识不能重复" }
        addresses.forEach { ResourceAddress.parse(it.address, settings) }
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        validate(connection)
        return CoapDeviceSession(CoapSettings(connection))
    }
}

internal class CoapSettings(connection: DeviceConnection) {
    val endpoint = URI.create(connection.connectionString)
    val timeoutMillis = connection.timeoutMillis
    init {
        require(connection.driverId == null || connection.driverId == "coap") { "驱动与连接协议不匹配" }
        require(endpoint.scheme == "coap" && endpoint.host != null && endpoint.rawUserInfo == null && endpoint.rawFragment == null) { "连接须为不带凭据的 CoAP UDP 地址" }
    }
}

internal data class ResourceAddress(val resource: URI, val pointer: JsonPointer) {
    companion object {
        fun parse(address: String, settings: CoapSettings): ResourceAddress {
            val path = URI.create(address.substringBefore('#'))
            require(!path.isAbsolute && path.rawAuthority == null) { "点位资源须位于当前设备" }
            val pointer = address.substringAfter('#', "")
            require(pointer.isEmpty() || pointer.startsWith('/')) { "JSON Pointer 须为空或以 / 开头" }
            return ResourceAddress(settings.endpoint.resolve(path), JsonPointer.compile(pointer))
        }
    }
}
