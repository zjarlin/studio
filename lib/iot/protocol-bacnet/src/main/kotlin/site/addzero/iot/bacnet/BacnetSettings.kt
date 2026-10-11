package site.addzero.iot.bacnet

import com.serotonin.bacnet4j.type.enumerated.ObjectType
import com.serotonin.bacnet4j.type.enumerated.PropertyIdentifier
import com.serotonin.bacnet4j.type.primitive.ObjectIdentifier
import com.serotonin.bacnet4j.type.primitive.UnsignedInteger
import com.serotonin.bacnet4j.exception.BACnetRuntimeException
import site.addzero.iot.device.DeviceConnection
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

internal class BacnetSettings(connection: DeviceConnection) {
    private val uri = URI.create(connection.connectionString.removePrefix("bacnet:"))
    val host: String
    val port: Int
    val localDeviceId: Int
    val localAddress: String
    val localPort: Int
    val timeoutMillis = connection.timeoutMillis

    init {
        require(connection.driverId == null || connection.driverId == "bacnet") { "驱动与连接协议不匹配" }
        require(connection.connectionString.startsWith("bacnet:udp://") && uri.host != null) {
            "BACnet/IP 连接须为 bacnet:udp://主机:端口"
        }
        require(uri.rawUserInfo == null && uri.rawFragment == null && uri.path.isNullOrEmpty()) {
            "BACnet 连接不能包含凭据、路径或片段"
        }
        host = uri.host
        require(!host.contains(':')) { "当前只提供 BACnet/IPv4" }
        port = if (uri.port == -1) 47808 else uri.port
        require(port in 1..65535) { "远端 UDP 端口不合法" }
        val entries = uri.rawQuery.orEmpty().split('&').filter(String::isNotEmpty).map { parameter ->
            val key = URLDecoder.decode(parameter.substringBefore('='), StandardCharsets.UTF_8)
            val value = URLDecoder.decode(parameter.substringAfter('=', ""), StandardCharsets.UTF_8)
            key to value
        }
        require(entries.map { it.first }.distinct().size == entries.size) { "BACnet 连接参数不能重复" }
        val options = entries.toMap()
        require(options.keys.all { it in setOf("local-device-id", "local-address", "local-port") }) {
            "存在不支持的 BACnet 连接参数"
        }
        localDeviceId = options["local-device-id"]?.toInt() ?: 0
        localPort = options["local-port"]?.toInt() ?: 0
        localAddress = options["local-address"] ?: "0.0.0.0"
        require(localDeviceId in 0..4_194_302) { "本地设备实例号不合法" }
        require(localPort in 0..65535) { "本地 UDP 端口不合法" }
        val octets = localAddress.split('.')
        require(octets.size == 4 && octets.all { it.toIntOrNull() in 0..255 }) { "本地绑定地址须为 IPv4 地址" }
    }
}

/** 点位配置仅描述对象与属性，实际报文编解码交给 SDK。 */
internal data class BacnetAddress(
    val objectId: ObjectIdentifier,
    val propertyId: PropertyIdentifier,
    val arrayIndex: UnsignedInteger?,
) {
    companion object {
        fun parse(address: String): BacnetAddress {
            val sections = address.split('/')
            require(sections.size in 2..3) { "点位格式须为 对象类型:实例号/属性[/数组索引]" }
            val objectParts = sections[0].split(':')
            require(objectParts.size == 2) { "BACnet 对象须包含类型和实例号" }
            val objectType = objectParts[0].toIntOrNull()?.let {
                require(it in 0..1023) { "BACnet 对象类型不合法" }
                ObjectType.forId(it)
            } ?: sdkName { ObjectType.forName(objectParts[0]) }
            val instance = objectParts[1].toInt()
            require(instance in 0..4_194_303) { "BACnet 对象实例号不合法" }
            val propertyId = sections[1].toIntOrNull()?.let {
                require(it in 0..4_194_303) { "BACnet 属性编号不合法" }
                PropertyIdentifier.forId(it)
            } ?: sdkName { PropertyIdentifier.forName(sections[1]) }
            val arrayIndex = sections.getOrNull(2)?.let {
                val index = it.toLong()
                require(index in 0..4_294_967_295L) { "BACnet 数组索引不合法" }
                UnsignedInteger(index)
            }
            return BacnetAddress(ObjectIdentifier(objectType, instance), propertyId, arrayIndex)
        }

        private fun <T> sdkName(resolve: () -> T): T = try {
            resolve()
        } catch (error: BACnetRuntimeException) {
            throw IllegalArgumentException("未知 BACnet 对象类型或属性名称", error)
        }
    }
}
