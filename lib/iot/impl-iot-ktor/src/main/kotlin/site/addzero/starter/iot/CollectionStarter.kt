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
import org.koin.core.annotation.Single
import site.addzero.iot.runtime.DeviceCollectionRuntime
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseStarter

/** 将装配采集运行时绑定到 Ktor 应用生命周期。 */
@Single
class CollectionStarter(
    private val runtime: DeviceCollectionRuntime,
    private val config: IotRuntimeConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 210

    override val dependsOn = setOf(DatabaseStarter::class)

    override val enabled: Boolean
        get() = config.collectionEnabled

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
                    delay(config.collectionRetryDelayMillis)
                }
            }
        }
        target.monitor.subscribe(ApplicationStopping) { scope.cancel() }
    }
}
