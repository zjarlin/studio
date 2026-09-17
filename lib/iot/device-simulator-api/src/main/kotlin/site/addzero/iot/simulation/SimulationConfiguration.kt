package site.addzero.iot.simulation

data class SimulationPoint(
    val identifier: String,
    val address: String,
    val value: Any,
    val writable: Boolean = true,
    val name: String = identifier,
    val description: String = "",
    val dataType: String? = null,
    val writeAddress: String? = null,
)

data class SimulationConfiguration(
    val protocol: String,
    val points: List<SimulationPoint>,
    val host: String = "127.0.0.1",
    val port: Int = 0,
    val unitId: Int = 1,
    val actions: List<SimulationAction> = emptyList(),
    val events: List<SimulationEvent> = emptyList(),
    val mqtt: MessageSimulationOptions = MessageSimulationOptions(),
    val transport: String? = null,
    val serial: SerialSimulationOptions = SerialSimulationOptions(),
) {
    init {
        require(protocol.isNotBlank()) { "请选择模拟协议" }
        require(host.isNotBlank() && host.length <= 255) { "监听地址不合法" }
        require(port in 0..65535) { "端口须为 0 至 65535，0 表示自动分配" }
        require(unitId in 1..247) { "设备站号须为 1 至 247" }
        require(points.size in 1..500) { "请配置 1 至 500 个模拟点位" }
        require(points.map { it.identifier }.distinct().size == points.size) { "属性标识不能重复" }
        require(points.map { it.address }.distinct().size == points.size) { "模拟点位地址不能重复" }
        require(protocol == "opcua" || (actions.isEmpty() && events.isEmpty())) { "此协议通过点位写入和条件变化模拟动作与事件，不提供原生方法或事件" }
        require(actions.map { it.identifier }.distinct().size == actions.size) { "模拟动作标识不能重复" }
        require(events.map { it.identifier }.distinct().size == events.size) { "模拟事件标识不能重复" }
        points.forEach {
            require(it.identifier.matches(Regex("[A-Za-z_][A-Za-z0-9_.-]{0,99}"))) { "属性标识不合法" }
            require(it.address.isNotBlank() && it.address.length <= 1000) { "模拟点位地址不合法" }
            require(it.writeAddress == null || it.writeAddress.isNotBlank() && it.writeAddress.length <= 1000) { "模拟写地址不合法" }
            require(it.name.length <= 255 && it.description.length <= 2000) { "点位名称或说明过长" }
        }
    }
}

data class MessageSimulationOptions(
    val publishIntervalMillis: Long = 1000,
    val qos: Int = 1,
    val retained: Boolean = true,
) {
    init {
        require(publishIntervalMillis == 0L || publishIntervalMillis in 100..86_400_000) { "发布周期须为 0 或 100 至 86400000 毫秒；0 表示仅改值发布" }
        require(qos in 0..2) { "QoS 须为 0 至 2" }
    }
}

data class SimulationAction(
    val identifier: String,
    val objectAddress: String,
    val methodAddress: String,
    val inputTypes: List<String> = emptyList(),
    val outputValues: List<Any> = emptyList(),
    val updates: Map<String, Any> = emptyMap(),
)

data class SimulationEvent(val identifier: String, val sourceAddress: String = "i=2253")
