package site.addzero.starter.iot

import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStarted
import io.ktor.server.application.ApplicationStopping
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineName
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.koin.core.annotation.Single
import site.addzero.iot.simulation.SimulationRuntimeMaintenance
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseStarter

/** 将模拟器实例回收和停机清理绑定到 Ktor 应用生命周期。 */
@Single
class SimulationStarter(
    private val simulator: SimulationRuntimeMaintenance,
    private val config: IotRuntimeConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 211

    override val dependsOn = setOf(DatabaseStarter::class)

    override val enabled: Boolean
        get() = config.simulatorEnabled

    override fun install(target: Application) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + CoroutineName("device-simulation"))
        target.monitor.subscribe(ApplicationStarted) {
            scope.launch {
                while (isActive) {
                    delay(config.simulatorReapIntervalMillis)
                    try {
                        simulator.reap()
                    } catch (error: CancellationException) {
                        throw error
                    } catch (error: Exception) {
                        target.environment.log.error("模拟器状态检查失败", error)
                    }
                }
            }
        }
        target.monitor.subscribe(ApplicationStopping) {
            scope.cancel()
            runBlocking { simulator.shutdown() }
        }
    }
}
