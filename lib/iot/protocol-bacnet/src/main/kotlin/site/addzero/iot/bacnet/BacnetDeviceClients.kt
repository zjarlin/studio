package site.addzero.iot.bacnet

import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.DeviceOperation
import site.addzero.iot.device.DeviceOption
import site.addzero.iot.device.DeviceProtocol
import site.addzero.iot.device.DeviceSession

/** BACnet/IP 的编码、UDP 传输与响应关联由 BACnet4J 负责。 */
object BacnetDeviceClients {
    fun create(): DeviceClient = BacnetDeviceClient()
}

internal class BacnetDeviceClient : DeviceClient {
    override fun protocols() = listOf(
        DeviceProtocol(
            code = "bacnet",
            name = "BACnet/IP",
            driverId = "bacnet",
            operations = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
            transports = listOf("udp"),
            defaultTransport = "udp",
            options = listOf(
                DeviceOption("local-device-id", "INT", defaultValue = "0", description = "本地 BACnet 设备实例号"),
                DeviceOption("local-address", "STRING", defaultValue = "0.0.0.0", description = "本地 IPv4 绑定地址"),
                DeviceOption("local-port", "INT", defaultValue = "0", description = "本地 UDP 端口，0 为自动选择"),
            ),
            connectionExample = "bacnet:udp://127.0.0.1:47808?local-device-id=1234",
            addressExample = "analog-input:1/present-value",
        ),
    )

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        BacnetSettings(connection)
        validateAddresses(addresses)
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        validate(connection)
        val session = BacnetDeviceSession(BacnetSettings(connection))
        try {
            session.initialize()
            return session
        } catch (error: Throwable) {
            session.close()
            throw error
        }
    }
}

internal fun validateAddresses(addresses: List<DeviceAddress>) {
    require(addresses.size <= 500 && addresses.map { it.key }.distinct().size == addresses.size) {
        "点位最多 500 个且属性标识不能重复"
    }
    addresses.forEach { BacnetAddress.parse(it.address) }
}
