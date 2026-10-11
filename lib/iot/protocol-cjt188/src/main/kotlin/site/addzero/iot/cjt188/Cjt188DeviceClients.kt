package site.addzero.iot.cjt188

import site.addzero.iot.device.*

/** 通过发布的帧编解码库读取水表和燃气表当前数据块。 */
object Cjt188DeviceClients {
    fun create(): DeviceClient = Cjt188DeviceClient()
}

internal class Cjt188DeviceClient : DeviceClient {
    override fun protocols() = listOf(DeviceProtocol(
        code = "cjt188", name = "CJ/T 188-2004", driverId = "cjt188",
        operations = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
        transports = listOf("tcp"), defaultTransport = "tcp",
        options = listOf(
            DeviceOption("meter-address", "STRING", required = true, description = "十四位十进制表地址"),
            DeviceOption("meter-type", "INTEGER", required = true, description = "十进制仪表类型：16至19水表，48燃气表"),
        ),
        connectionExample = "cjt188:tcp://127.0.0.1:37121?meter-address=00000000000001&meter-type=16",
        addressExample = "901F/total-volume",
    ))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        Cjt188Settings(connection)
        validateAddresses(addresses)
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        val settings = Cjt188Settings(connection)
        val session = Cjt188DeviceSession(settings)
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
    addresses.forEach { Cjt188Field.parse(it.address) }
}
