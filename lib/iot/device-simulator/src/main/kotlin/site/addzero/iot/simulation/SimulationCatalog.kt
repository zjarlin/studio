package site.addzero.iot.simulation

private val numericTypes = listOf("BOOL", "INT", "UINT", "WORD", "DINT", "UDINT", "DWORD", "REAL", "LREAL")
private val meter = SimulationTemplate("电表", listOf(
    SimulationPoint("voltage", "holding-register:1:REAL", 220.0, name = "电压", description = "A 相电压，单位 V"),
    SimulationPoint("current", "holding-register:3:REAL", 12.5, name = "电流", description = "A 相电流，单位 A"),
    SimulationPoint("enabled", "coil:1:BOOL", true, name = "运行开关", description = "客户端可写的启停状态"),
    SimulationPoint("alarm", "discrete-input:1:BOOL", false, false, "故障输入", "客户端只读；服务端可模拟故障"),
))
internal val simulationProtocols = listOf(
    "modbus-tcp" to "Modbus TCP", "modbus-rtu" to "Modbus RTU（TCP 帧传输）", "modbus-ascii" to "Modbus ASCII（TCP 帧传输）",
).map { (code, name) ->
    SimulationProtocol(code, name, "holding-register:1:INT", 1234, numericTypes + listOf("LINT", "ULINT", "LWORD"),
        "地址从 1 开始。coil 为可写线圈；discrete-input、input-register 为只读输入；holding-register 为保持寄存器。RTU/ASCII 使用 TCP 承载相应帧格式。", listOf(meter))
} + listOf(
    SimulationProtocol("s7", "Siemens S7", "%DB1.DBW0:INT", 1234, numericTypes + listOf("SINT", "USINT", "BYTE", "CHAR"),
        "M 是内部标志，I 是输入，Q 是输出，DB 是数据块。支持 M0.0、Q0.1、DB1.DBW0 及完整 PLC4X 地址；选择对应类型。",
        listOf(SimulationTemplate("三色灯", listOf(
            SimulationPoint("running", "M0.0", false, true, "运行标志", "内部运行状态", "BOOL"),
            SimulationPoint("redLight", "Q0.1", false, true, "红灯", "报警或故障", "BOOL"),
            SimulationPoint("yellowLight", "Q0.2", false, true, "黄灯", "等待或警告", "BOOL"),
            SimulationPoint("greenLight", "Q0.3", true, true, "绿灯", "正常运行", "BOOL"),
            SimulationPoint("emergency", "I0.0", false, false, "急停输入", "客户端只读的现场输入", "BOOL"),
        )))),
    SimulationProtocol("opcua", "OPC UA", "ns=2;s=Temperature", 23.5,
        listOf("Boolean", "SByte", "Byte", "Int16", "UInt16", "Int32", "UInt32", "Int64", "UInt64", "Float", "Double", "String"),
        "使用 ns=2 至 ns=32 的节点地址；名称作为节点显示名，说明作为节点描述。支持方法、事件和客户端读写。",
        listOf(SimulationTemplate("温度与开关", listOf(
            SimulationPoint("temperature", "ns=2;s=Temperature", 23.5, true, "温度", "环境温度，单位 ℃", "Double"),
            SimulationPoint("enabled", "ns=2;s=Enabled", true, true, "运行开关", "运行许可", "Boolean"),
        )))),
)

internal fun prepareSimulation(configuration: SimulationConfiguration): SimulationConfiguration {
    val protocol = requireNotNull(simulationProtocols.find { it.code == configuration.protocol }) { "不支持的模拟协议" }
    val points = configuration.points.map { point ->
        val type = point.dataType?.takeIf { it.isNotBlank() }
        require(type == null || type in protocol.dataTypes) { "不支持的数据类型：$type" }
        val source = point.address.trim()
        val address = when {
            protocol.code == "s7" -> {
                val upper = source.uppercase().removePrefix("%")
                val inferred = if (upper.matches(Regex("(?:[MIQ]X?|DB\\d+\\.DBX)\\d+\\.[0-7]"))) "BOOL" else type
                require(':' in upper || inferred != null) { "请为 S7 地址选择数据类型" }
                "%" + if (':' in upper) upper else "$upper:$inferred"
            }
            protocol.code.startsWith("modbus-") && source.count { it == ':' } == 1 -> {
                require(type != null) { "请为 Modbus 地址选择数据类型" }
                "$source:$type"
            }
            else -> source
        }
        if (protocol.code != "opcua" && type != null) {
            require(address.substringAfterLast(':').substringBefore('[') == type) { "地址中的类型与所选类型不一致" }
        }
        val writable = point.writable && !address.startsWith("discrete-input:") && !address.startsWith("input-register:")
        point.copy(address = address, writable = writable, dataType = type)
    }
    return configuration.copy(points = points)
}
