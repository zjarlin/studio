package site.addzero.iot.simulation

/** 服务端 SPI：每个实现提供目录和成熟 SDK 适配器，不能用客户端驱动冒充模拟能力。 */
interface SimulationProvider {
    val protocols: List<SimulationProtocol>
    suspend fun start(configuration: SimulationConfiguration, options: SimulatorRuntimeOptions): SimulatedDevice
    fun prepare(configuration: SimulationConfiguration): SimulationConfiguration =
        prepareSimulation(configuration, protocols.single { it.code == configuration.protocol })
}
