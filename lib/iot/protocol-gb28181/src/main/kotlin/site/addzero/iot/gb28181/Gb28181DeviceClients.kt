package site.addzero.iot.gb28181

import site.addzero.iot.device.*

/**
 * GB/T 28181 信令只读驱动：平台作为上级平台接受设备注册，并用标准 MANSCDP 查询设备状态。
 *
 * 这是平台侧**监听**型驱动（设备主动注册），因此连接串填平台自己的监听地址而不是设备地址。
 */
object Gb28181DeviceClients {
    fun create(): DeviceClient = Gb28181DeviceClient()
}

internal class Gb28181DeviceClient : DeviceClient {
    override fun protocols() = listOf(DeviceProtocol(
        code = "gb28181", name = "GB/T 28181 信令", driverId = "gb28181",
        operations = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
        transports = listOf("udp"), defaultTransport = "udp",
        options = listOf(
            DeviceOption("server-id", "STRING", required = true, description = "平台 20 位国标编码，须与设备配置一致"),
            DeviceOption("realm", "STRING", description = "Digest 鉴权域，缺省取 server-id 前 10 位"),
            DeviceOption("password", "STRING", secret = true, description = "Digest 鉴权口令；留空则不挑战注册"),
        ),
        connectionExample = "gb28181:udp://0.0.0.0:5060?server-id=34020000002000000001&password=pf-probe-2026",
        addressExample = "Query:DeviceStatus/Online",
    ))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        Gb28181Settings(connection)
        validateAddresses(addresses)
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        val session = Gb28181DeviceSession(Gb28181Settings(connection))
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
    addresses.forEach { Gb28181Address.parse(it.address) }
}
