package site.addzero.iot.fins

import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.DeviceOperation
import site.addzero.iot.device.DeviceOption
import site.addzero.iot.device.DeviceProtocol
import site.addzero.iot.device.DeviceSession

/** 单网络 FINS 内存读取与轮询观察，复用统一设备会话契约。 */
object FinsDeviceClients {
    fun create(): DeviceClient = FinsDeviceClient()
}

internal class FinsDeviceClient : DeviceClient {
    override fun protocols() = listOf(DeviceProtocol(
        code = "fins", name = "Omron FINS", driverId = "fins",
        operations = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
        transports = listOf("tcp", "udp"), defaultTransport = "tcp",
        options = listOf(
            DeviceOption("source-node", "INT", description = "源节点，TCP 默认 0 自动协商，UDP 默认 10"),
            DeviceOption("destination-node", "INT", description = "目标节点，TCP 默认协商结果，UDP 默认 1"),
            DeviceOption("word-order", "STRING", defaultValue = "high-first", description = "多字数值的字序：high-first 或 low-first"),
        ),
        connectionExample = "fins:tcp://127.0.0.1:9600",
        addressExample = "DM100:FLOAT32",
    ))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        FinsSettings(connection)
        validateAddresses(addresses)
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        validate(connection)
        val settings = FinsSettings(connection)
        val transport = when (settings.transport) {
            "tcp" -> TcpFinsTransport(settings)
            else -> UdpFinsTransport(settings)
        }
        val session = FinsDeviceSession(settings, transport)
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
    addresses.forEach { FinsAddress.parse(it.address) }
}
