package site.addzero.iot.simulation

import kotlinx.coroutines.*
import java.util.ServiceLoader

internal class InstalledSimulator(private val options: SimulatorRuntimeOptions) : DeviceSimulator {
    private val providers = ServiceLoader.load(SimulationProvider::class.java, javaClass.classLoader).toList()
    private val catalog = providers.flatMap { provider -> provider.protocols.map { it.code to provider } }
        .also { require(it.map { entry -> entry.first }.distinct().size == it.size) { "模拟协议 SPI 重复注册" } }.toMap()
    override fun protocols() = providers.flatMap { it.protocols }.sortedBy { it.code }
    private fun provider(code: String) = requireNotNull(catalog[code]) { "没有安装此协议的模拟服务实现：$code" }
    override fun prepare(configuration: SimulationConfiguration) = provider(configuration.protocol).prepare(configuration)

    override suspend fun start(configuration: SimulationConfiguration): SimulatedDevice {
        var device: SimulatedDevice? = null
        try {
            return withContext(Dispatchers.IO) {
                withTimeout(options.startupTimeoutMillis) {
                    provider(configuration.protocol).start(prepare(configuration), options).also { device = it }
                }
            }
        } catch (error: Throwable) {
            withContext(NonCancellable + Dispatchers.IO) { device?.stop() }
            throw error
        }
    }
}
