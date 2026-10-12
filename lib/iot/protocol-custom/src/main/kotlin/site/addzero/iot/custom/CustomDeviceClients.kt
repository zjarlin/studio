package site.addzero.iot.custom

import site.addzero.iot.device.*

/** 自定义帧设备读取：请求字节、字段偏移与类型全部由配置给出。 */
object CustomDeviceClients {
    fun create(): DeviceClient = CustomDeviceClient()
}

internal class CustomDeviceClient : DeviceClient {
    override fun protocols() = listOf(
        DeviceProtocol(
            code = "custom-tcp", name = "自定义 TCP 帧", driverId = "custom-tcp",
            operations = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
            transports = listOf("tcp"), defaultTransport = "tcp",
            options = listOf(
                DeviceOption("request", "STRING", defaultValue = "00", description = "读取请求的十六进制字节，例如 01 03 00 00"),
                DeviceOption("frame-mode", "STRING", defaultValue = "raw", description = "帧定界方式：raw 或 delimiter"),
                DeviceOption("delimiter", "STRING", description = "delimiter 模式的帧尾字节，例如 0D0A"),
                DeviceOption("byte-order", "STRING", defaultValue = "big-endian", description = "字段内字节序：big-endian 或 little-endian"),
            ),
            connectionExample = "custom:tcp://127.0.0.1:38000?request=01&frame-mode=raw&byte-order=big-endian",
            addressExample = "0:FLOAT32",
        ),
        DeviceProtocol(
            code = "custom-udp", name = "自定义 UDP 帧", driverId = "custom-udp",
            operations = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
            transports = listOf("udp"), defaultTransport = "udp",
            options = listOf(
                DeviceOption("request", "STRING", defaultValue = "00", description = "读取请求的十六进制字节"),
                DeviceOption("byte-order", "STRING", defaultValue = "big-endian", description = "字段内字节序：big-endian 或 little-endian"),
            ),
            connectionExample = "custom:udp://127.0.0.1:38001?request=01&byte-order=big-endian",
            addressExample = "0:FLOAT32",
        ),
    )

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        CustomSettings(connection)
        validateAddresses(addresses)
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        val settings = CustomSettings(connection)
        val session = CustomDeviceSession(settings)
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
    addresses.forEach { CustomField.parse(it.address) }
}
