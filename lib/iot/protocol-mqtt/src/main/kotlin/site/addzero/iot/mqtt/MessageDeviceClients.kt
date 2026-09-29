package site.addzero.iot.mqtt

import site.addzero.iot.device.*

object MessageDeviceClients {
    fun create(): DeviceClient = MessageDeviceClient()
}

internal class MessageDeviceClient : DeviceClient {
    override fun protocols() = listOf(DeviceProtocol(
        code = "mqtt", name = "MQTT 3.1.1", driverId = "mqtt",
        operations = setOf(DeviceOperation.READ, DeviceOperation.WRITE, DeviceOperation.OBSERVE),
        transports = listOf("tcp", "ssl"), defaultTransport = "tcp", subscriptionBased = true,
        options = listOf(
            DeviceOption("qos", "INTEGER", defaultValue = "1", description = "消息交付等级 0/1/2，发布确认不代表设备执行"),
            DeviceOption("max-age-ms", "LONG", defaultValue = "10000", description = "超过有效期没有新消息时标记 STALE"),
            DeviceOption("keep-alive", "INTEGER", defaultValue = "10", description = "Broker 心跳秒数，与设备数据有效期独立"),
            DeviceOption("username", "STRING", description = "Broker 用户名"),
            DeviceOption("password", "STRING", description = "Broker 密码", secret = true),
        ),
        connectionExample = "mqtt:tcp://127.0.0.1:1883?qos=1&max-age-ms=10000",
        addressExample = "device/state#/temperature",
    ))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        BrokerSettings(connection)
        require(addresses.map { it.key }.distinct().size == addresses.size) { "属性标识不能重复" }
        addresses.forEach { TopicAddress.parse(it.address) }
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        val session = MessageDeviceSession(BrokerSettings(connection))
        try {
            session.connect()
            return session
        } catch (error: Throwable) {
            session.close()
            throw error
        }
    }
}
