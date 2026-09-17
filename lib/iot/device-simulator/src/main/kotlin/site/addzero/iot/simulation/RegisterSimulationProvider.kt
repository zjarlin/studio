package site.addzero.iot.simulation

internal val numericTypes = listOf("BOOL", "INT", "UINT", "WORD", "DINT", "UDINT", "DWORD", "REAL", "LREAL")
internal val meter = SimulationTemplate("电表", listOf(
    SimulationPoint("voltage", "holding-register:1:REAL", 220.0, name = "电压", description = "A 相电压，单位 V"),
    SimulationPoint("current", "holding-register:3:REAL", 12.5, name = "电流", description = "A 相电流，单位 A"),
    SimulationPoint("enabled", "coil:1:BOOL", true, name = "运行开关", description = "客户端可写的启停状态"),
    SimulationPoint("alarm", "discrete-input:1:BOOL", false, false, "故障输入", "客户端只读；服务端可模拟故障"),
))

class RegisterSimulationProvider : SimulationProvider {
    override suspend fun start(configuration: SimulationConfiguration, options: SimulatorRuntimeOptions): SimulatedDevice =
        site.addzero.iot.simulation.registers.RegisterDevice.start(configuration, options)
    override val protocols = listOf(
    "modbus-tcp" to "Modbus TCP", "modbus-rtu" to "Modbus RTU", "modbus-ascii" to "Modbus ASCII",
    ).map { (code, name) ->
    SimulationProtocol(code, name, "holding-register:1:INT", 1234, numericTypes + listOf("LINT", "ULINT", "LWORD"),
        "地址从 1 开始。coil 为可写线圈；discrete-input、input-register 为只读输入；holding-register 为保持寄存器。RTU/ASCII 默认串口；可显式选择 TCP 帧传输。", listOf(meter),
        transports = if (code == "modbus-tcp") listOf("tcp") else listOf("serial", "tcp"), serverLibrary = "j2mod")
}
}
