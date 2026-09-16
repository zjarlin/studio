package site.addzero.iot.simulation

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import tools.jackson.module.kotlin.jacksonObjectMapper

internal class ProcessSimulator(private val options: SimulatorRuntimeOptions) : DeviceSimulator {
    override fun protocols(): List<SimulationProtocol> = simulationProtocols

    override fun prepare(configuration: SimulationConfiguration) = prepareSimulation(configuration)

    override suspend fun start(configuration: SimulationConfiguration): SimulatedDevice {
        var session: WorkerSession? = null
        try {
            return withContext(Dispatchers.IO) {
                require(protocols().any { it.code == configuration.protocol }) { "不支持的模拟协议" }
                val process = try {
                    ProcessBuilder(options.executable, "-B", "-u", "-m", "device_simulator")
                        .directory(WorkerResources.directory.toFile())
                        .redirectError(ProcessBuilder.Redirect.DISCARD)
                        .start()
                } catch (error: java.io.IOException) {
                    throw IllegalStateException("模拟引擎无法启动，请检查 Python 运行环境配置", error)
                }
                val created = WorkerSession(process, options, jacksonObjectMapper())
                session = created
                created.initialize(prepare(configuration))
                created
            }
        } catch (error: Throwable) {
            session?.terminate()
            throw error
        }
    }
}
