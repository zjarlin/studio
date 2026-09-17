package site.addzero.iot.simulation

class NodeSimulationProvider : SimulationProvider {
    override suspend fun start(configuration: SimulationConfiguration, options: SimulatorRuntimeOptions): SimulatedDevice =
        site.addzero.iot.simulation.nodes.NodeDevice.start(configuration, options)
    override val protocols = listOf(
        SimulationProtocol("opcua", "OPC UA", "ns=2;s=Temperature", 23.5,
        listOf("Boolean", "SByte", "Byte", "Int16", "UInt16", "Int32", "UInt32", "Int64", "UInt64", "Float", "Double", "String"),
        "使用 ns=2 至 ns=32 的节点地址；名称作为节点显示名，说明作为节点描述。支持方法、事件和客户端读写。",
        listOf(SimulationTemplate("温度与开关", listOf(
            SimulationPoint("temperature", "ns=2;s=Temperature", 23.5, true, "温度", "环境温度，单位 ℃", "Double"),
            SimulationPoint("enabled", "ns=2;s=Enabled", true, true, "运行开关", "运行许可", "Boolean"),
        ))), transports = listOf("tcp"), serverLibrary = "Eclipse Milo")
    )
}
