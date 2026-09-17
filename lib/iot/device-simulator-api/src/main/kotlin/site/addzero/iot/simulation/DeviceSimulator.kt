package site.addzero.iot.simulation

data class SimulationProtocol(
    val code: String, val name: String, val addressExample: String, val valueExample: Any,
    val dataTypes: List<String> = emptyList(),
    val addressHint: String = "",
    val templates: List<SimulationTemplate> = emptyList(),
    val transports: List<String> = listOf("tcp"),
    val serverLibrary: String = "",
    val clientDriverIds: List<String> = emptyList(),
)

data class SimulationTemplate(val name: String, val points: List<SimulationPoint>)

interface DeviceSimulator {
    fun protocols(): List<SimulationProtocol>
    fun prepare(configuration: SimulationConfiguration): SimulationConfiguration = configuration
    suspend fun start(configuration: SimulationConfiguration): SimulatedDevice
}

interface SimulatedDevice {
    val connectionString: String
    val isRunning: Boolean

    /** Atomically validates all changes before applying them. Keys are configured identifiers. */
    suspend fun update(values: Map<String, Any>)

    /** 从服务端实际存储读取当前值，包含外部客户端的写入。 */
    suspend fun snapshot(): Map<String, Any>

    /** Emits a declared native event. Protocols without native events reject this operation. */
    suspend fun emit(identifier: String, fields: Map<String, Any>)

    /** Idempotent. Releases the listening socket and all device resources. */
    suspend fun stop()
}
