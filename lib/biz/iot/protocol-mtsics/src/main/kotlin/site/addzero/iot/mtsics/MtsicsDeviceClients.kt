package site.addzero.iot.mtsics

import site.addzero.iot.device.*

/** Mettler-Toledo MT-SICS 称重终端透明 TCP 读取，不提供去皮或清零。 */
object MtsicsDeviceClients {
    fun create(): DeviceClient = MtsicsDeviceClient()
}

internal class MtsicsDeviceClient : DeviceClient {
    override fun protocols() = listOf(DeviceProtocol(
        code = "mtsics", name = "Mettler-Toledo MT-SICS", driverId = "mtsics",
        operations = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
        transports = listOf("tcp"), defaultTransport = "tcp",
        connectionExample = "mtsics:tcp://127.0.0.1:1701",
        addressExample = "net",
    ))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        MtsicsSettings(connection)
        validateAddresses(addresses)
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        val settings = MtsicsSettings(connection)
        val session = MtsicsDeviceSession(settings)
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
    addresses.forEach { MtsicsField.parse(it.address) }
}
