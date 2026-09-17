package site.addzero.iot.simulation

/** 串口模型不依赖设备 SDK；虚拟端口由实现分配，物理模式显式指定服务端端口。 */
data class SerialSimulationOptions(
    val mode: String = "virtual",
    val port: String = "",
    val clientPort: String = "",
    val baudRate: Int = 9600,
    val dataBits: Int = 8,
    val stopBits: Int = 1,
    val parity: String = "none",
    val virtualPortKey: String? = null,
) {
    init {
        require(mode in setOf("virtual", "physical")) { "串口模式须为 virtual 或 physical" }
        require(mode != "physical" || port.isNotBlank() && clientPort.isNotBlank() && port != clientPort) { "物理串口需要分别指定线缆两端的服务端和客户端串口" }
        require(listOf(port, clientPort).all { path -> path.length <= 255 && path.none { it.isWhitespace() || it in "?#&" } }) { "串口路径不能包含空白或 URL 参数" }
        require(baudRate in 50..4_000_000) { "波特率须为 50 至 4000000" }
        require(dataBits in 5..8) { "数据位须为 5 至 8" }
        require(stopBits in 1..2) { "停止位须为 1 或 2" }
        require(parity in setOf("none", "odd", "even", "mark", "space")) { "校验位不合法" }
        require(virtualPortKey == null || virtualPortKey.matches(Regex("[A-Za-z0-9_-]{1,80}"))) { "虚拟串口键不合法" }
    }
}
