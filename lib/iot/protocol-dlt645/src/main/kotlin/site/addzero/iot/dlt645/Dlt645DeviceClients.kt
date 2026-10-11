package site.addzero.iot.dlt645

import site.addzero.iot.device.*

/** DL/T 645-2007 透明 TCP 读取，不提供串口或写表操作。 */
object Dlt645DeviceClients {
    fun create(): DeviceClient = Dlt645DeviceClient()
}

internal class Dlt645DeviceClient : DeviceClient {
    override fun protocols() = listOf(DeviceProtocol(
        code = "dlt645", name = "DL/T 645-2007", driverId = "dlt645",
        operations = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
        transports = listOf("tcp"), defaultTransport = "tcp",
        options = listOf(DeviceOption("meter-address", "STRING", required = true, description = "十二位十进制表地址")),
        connectionExample = "dlt645:tcp://127.0.0.1:37120?meter-address=000000000001",
        addressExample = "02010100",
    ))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        Dlt645Settings(connection)
        validateAddresses(addresses)
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        val settings = Dlt645Settings(connection)
        val session = Dlt645DeviceSession(settings)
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
    addresses.forEach { Dlt645Address.parse(it.address) }
}
