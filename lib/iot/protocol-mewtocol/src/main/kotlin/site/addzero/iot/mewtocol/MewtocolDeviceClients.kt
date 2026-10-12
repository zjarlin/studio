package site.addzero.iot.mewtocol

import site.addzero.iot.device.*

/** 松下 MEWTOCOL-COM 透明 TCP 读取，不提供写入或强制置位。 */
object MewtocolDeviceClients {
    fun create(): DeviceClient = MewtocolDeviceClient()
}

internal class MewtocolDeviceClient : DeviceClient {
    override fun protocols() = listOf(DeviceProtocol(
        code = "mewtocol", name = "Panasonic MEWTOCOL-COM", driverId = "mewtocol",
        operations = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
        transports = listOf("tcp"), defaultTransport = "tcp",
        options = listOf(DeviceOption("station", "INTEGER", required = true, description = "PLC 站号，1 到 99")),
        connectionExample = "mewtocol:tcp://127.0.0.1:2049?station=1",
        addressExample = "DT100:FLOAT32",
    ))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        MewtocolSettings(connection)
        validateAddresses(addresses)
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        val settings = MewtocolSettings(connection)
        val session = MewtocolDeviceSession(settings)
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
    addresses.forEach { MewtocolAddress.parse(it.address) }
}
