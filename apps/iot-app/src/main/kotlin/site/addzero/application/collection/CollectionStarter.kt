package site.addzero.application.collection

import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStarted
import io.ktor.server.application.ApplicationStopping
import io.ktor.server.config.ApplicationConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineName
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyRuntime
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseConfigSpi
import site.addzero.starter.database.DatabaseStarter

@Single
class CollectionStarter(
    private val runtime: AssemblyRuntime,
    private val config: ApplicationConfig,
    private val databaseConfig: DatabaseConfigSpi,
) : AppStarter {
    override val order = 210
    override val dependsOn = setOf(DatabaseStarter::class)
    override val enabled: Boolean
        get() = databaseConfig.enabled && (config.propertyOrNull("app.collection.enabled")?.getString()?.toBooleanStrict() ?: true)

    override fun install(target: Application) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + CoroutineName("device-collection"))
        target.monitor.subscribe(ApplicationStarted) {
            scope.launch {
                while (isActive) {
                    try {
                        runtime.run()
                    } catch (error: CancellationException) {
                        throw error
                    } catch (error: Exception) {
                        target.environment.log.error("设备采集调度失败", error)
                    }
                    delay(1000)
                }
            }
        }
        target.monitor.subscribe(ApplicationStopping) { scope.cancel() }
    }
}
