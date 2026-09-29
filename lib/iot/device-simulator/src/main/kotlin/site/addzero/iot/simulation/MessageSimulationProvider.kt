package site.addzero.iot.simulation

class MessageSimulationProvider : SimulationProvider {
    override suspend fun start(configuration: SimulationConfiguration, options: SimulatorRuntimeOptions): SimulatedDevice =
        site.addzero.iot.simulation.messages.MessageDevice.start(configuration, options)
    override val protocols = listOf(
        SimulationProtocol("mqtt", "MQTT 3.1.1", "device/state#/temperature", 23.5,
        listOf("Double", "Int64", "Boolean", "String"),
        "地址为具体主题#/JSON字段，例如 device/state#/temperature。指令使用独立主题，客户端发布后通过遥测反馈确认执行。模拟器自带本地 Broker；仅改值发布时周期填 0。",
        listOf(SimulationTemplate("温度与三色灯", listOf(
            SimulationPoint("temperature", "device/state#/temperature", 23.5, true, "温度", "环境温度，单位 ℃", "Double", "device/command#/temperature"),
            SimulationPoint("redLight", "device/state#/redLight", false, true, "红灯", "故障报警", "Boolean", "device/command#/redLight"),
            SimulationPoint("yellowLight", "device/state#/yellowLight", false, true, "黄灯", "等待或警告", "Boolean", "device/command#/yellowLight"),
            SimulationPoint("greenLight", "device/state#/greenLight", true, true, "绿灯", "正常运行", "Boolean", "device/command#/greenLight"),
            SimulationPoint("alarm", "device/state#/alarm", false, false, "故障输入", "设备上报，只读", "Boolean"),
        ))), transports = listOf("tcp"), serverLibrary = "Moquette + Eclipse Paho")
    )
}
