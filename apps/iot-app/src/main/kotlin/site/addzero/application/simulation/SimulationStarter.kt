package site.addzero.application.simulation

import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStarted
import io.ktor.server.application.ApplicationStopping
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.cancel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.koin.core.annotation.Single
import site.addzero.biz.iot.simulation.SimulatorService
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseStarter
import site.addzero.starter.database.DatabaseConfigSpi

@Single
class SimulationStarter(private val simulator: SimulatorService, private val databaseConfig: DatabaseConfigSpi) : AppStarter {
    override val dependsOn = setOf(DatabaseStarter::class)
    override val enabled get() = databaseConfig.enabled
    override fun install(target: Application) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        target.monitor.subscribe(ApplicationStarted) {
            scope.launch {
                while (isActive) {
                    delay(5000)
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
