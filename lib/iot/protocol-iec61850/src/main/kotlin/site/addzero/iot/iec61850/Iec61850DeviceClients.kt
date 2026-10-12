package site.addzero.iot.iec61850

import site.addzero.iot.device.*

/** IEC 61850 MMS 只读客户端，复用仓库自研的 ISO 栈分层实现。 */
object Iec61850DeviceClients {
    fun create(): DeviceClient = Iec61850DeviceClient()
}

internal class Iec61850DeviceClient : DeviceClient {
    override fun protocols() = listOf(DeviceProtocol(
        code = "iec61850", name = "IEC 61850 MMS", driverId = "iec61850",
        operations = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
        transports = listOf("tcp"), defaultTransport = "tcp",
        options = listOf(
            DeviceOption("session-selector", "INTEGER", defaultValue = "1", description = "会话/表示选择子，需与目标 IED 约定一致"),
        ),
        connectionExample = "iec61850:tcp://127.0.0.1:102",
        addressExample = "IED1/MMXU1.Vol.phsA:FLOAT32",
    ))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        Iec61850Settings(connection)
        validateAddresses(addresses)
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        val settings = Iec61850Settings(connection)
        val session = Iec61850DeviceSession(settings)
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
    addresses.forEach { Iec61850Address.parse(it.address) }
}
