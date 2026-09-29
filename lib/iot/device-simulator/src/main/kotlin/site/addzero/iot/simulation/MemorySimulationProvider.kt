package site.addzero.iot.simulation

class MemorySimulationProvider : SimulationProvider {
    override suspend fun start(configuration: SimulationConfiguration, options: SimulatorRuntimeOptions): SimulatedDevice =
        site.addzero.iot.simulation.memory.MemoryDevice.start(configuration, options)
    override val protocols = listOf(
        SimulationProtocol("s7", "Siemens S7", "%DB1.DBW0:INT", 1234, numericTypes + listOf("SINT", "USINT", "BYTE", "CHAR"),
        "M 是内部标志，I 是输入，Q 是输出，DB 是数据块。支持 M0.0、Q0.1、DB1.DBW0 及完整 PLC4X 地址；选择对应类型。",
        listOf(SimulationTemplate("三色灯", listOf(
            SimulationPoint("running", "M0.0", false, true, "运行标志", "内部运行状态", "BOOL"),
            SimulationPoint("redLight", "Q0.1", false, true, "红灯", "报警或故障", "BOOL"),
            SimulationPoint("yellowLight", "Q0.2", false, true, "黄灯", "等待或警告", "BOOL"),
            SimulationPoint("greenLight", "Q0.3", true, true, "绿灯", "正常运行", "BOOL"),
            SimulationPoint("emergency", "I0.0", false, false, "急停输入", "客户端只读的现场输入", "BOOL"),
        ))), transports = listOf("cotp"), serverLibrary = "Snap7 (JNA)")
    )
}
