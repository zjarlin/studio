package site.addzero.iot.modbusstrict

import site.addzero.iot.device.*

/** 严格 Modbus TCP 读取：三层匹配（事务号 + 功能码 + 精确字节数），丢弃被广播污染的帧。 */
object StrictModbusDeviceClients {
    fun create(): DeviceClient = StrictModbusDeviceClient()
}

internal class StrictModbusDeviceClient : DeviceClient {
    override fun protocols() = listOf(
        DeviceProtocol(
            code = "modbus-strict",
            // 名称里写死「只读」：目录是界面唯一的能力来源，不能让用户以为切过来还能下发控制。
            name = "Modbus TCP（严格帧校验 · 只读诊断）",
            driverId = "modbus-strict",
            operations = setOf(DeviceOperation.READ, DeviceOperation.OBSERVE),
            transports = listOf("tcp"),
            defaultTransport = "tcp",
            options = listOf(
                DeviceOption("unit-id", "INT", defaultValue = "1", description = "从站地址（Unit ID）；拨码决定，通常为 1"),
                DeviceOption(
                    "max-registers-per-request", "INT", defaultValue = "125",
                    description = "单个请求最多读取的寄存器数；调小可让响应帧长度避开同网段其他主站的帧形状",
                ),
                DeviceOption("max-bits-per-request", "INT", defaultValue = "2000", description = "单个请求最多读取的离散输入位数"),
                DeviceOption("retries", "INT", defaultValue = "3", description = "受到污染帧或超时干扰时的重试次数"),
                DeviceOption(
                    "avoid-byte-counts", "STRING",
                    description = "必须回避的响应字节数，逗号分隔（例如 3,24）。透明网桥会把同网段其它主站的响应广播过来并回填本连接的事务号，把邻居帧的字节数列在这里，驱动会主动缩小请求让两者不再撞车；可用 FrameContaminationProbe 现场测得。",
                ),
            ),
            // 示例不带 avoid-byte-counts：它是现场特定的帧形状，写进示例会被当成通用默认值。
            connectionExample = "modbus-strict:tcp://127.0.0.1:502?unit-id=1&max-registers-per-request=12",
            addressExample = "input-register:101:INT",
        ),
    )

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        StrictModbusSettings(connection)
        require(addresses.size <= 500 && addresses.map { it.key }.distinct().size == addresses.size) {
            "点位最多 500 个且属性标识不能重复"
        }
        addresses.forEach { StrictModbusAddress.parse(it.address) }
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        val settings = StrictModbusSettings(connection)
        val session = StrictModbusSession(settings)
        try {
            session.initialize()
            return session
        } catch (error: Throwable) {
            session.close()
            throw error
        }
    }
}
