package site.addzero.iot.simulation

data class SimulatorRuntimeOptions(
    val executable: String = "python3",
    val startupTimeoutMillis: Long = 30_000,
    val commandTimeoutMillis: Long = 5_000,
) {
    init {
        require(executable.isNotBlank())
        require(startupTimeoutMillis in 1_000..120_000)
        require(commandTimeoutMillis in 500..60_000)
    }
}

object DeviceSimulators {
    fun create(options: SimulatorRuntimeOptions = SimulatorRuntimeOptions()): DeviceSimulator = ProcessSimulator(options)
}
