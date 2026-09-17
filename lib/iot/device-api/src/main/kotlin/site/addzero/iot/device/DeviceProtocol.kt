package site.addzero.iot.device

enum class DeviceOperation { READ, WRITE, INVOKE, OBSERVE, EVENTS, DISCOVER }

data class DeviceProtocol(
    val code: String,
    val name: String,
    val driverId: String,
    val operations: Set<DeviceOperation>,
    val transports: List<String> = emptyList(),
    val defaultTransport: String? = null,
    val options: List<DeviceOption> = emptyList(),
    val connectionExample: String? = null,
    val addressExample: String? = null,
    val subscriptionBased: Boolean = false,
)

data class DeviceOption(
    val name: String,
    val type: String,
    val required: Boolean = false,
    val defaultValue: String? = null,
    val description: String? = null,
    val transport: String? = null,
    val secret: Boolean = false,
)

data class DeviceConnection(
    val connectionString: String,
    val driverId: String? = null,
    val timeoutMillis: Long = 5000,
) {
    init {
        require(connectionString.isNotBlank() && connectionString.length <= 4096) { "设备连接地址不合法" }
        require(timeoutMillis in 500..60_000) { "通信超时须为 0.5 至 60 秒" }
    }
}
