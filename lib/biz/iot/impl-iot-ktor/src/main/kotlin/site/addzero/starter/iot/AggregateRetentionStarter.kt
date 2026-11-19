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
import site.addzero.biz.iot.assembly.AggregateRetentionService
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseStarter

/** 把聚合遥测/告警 outbox 的保留期清理绑定到 Ktor 生命周期。 */
@Single
class AggregateRetentionStarter(
    private val retention: AggregateRetentionService,
    private val config: IotRuntimeConfigSpi,
) : AppStarter {
    override val order: Int get() = 215
    override val dependsOn = setOf(DatabaseStarter::class)
    override val enabled: Boolean get() = true

    override fun install(target: Application) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + CoroutineName("aggregate-retention"))
        target.monitor.subscribe(ApplicationStarted) {
            scope.launch {
                while (isActive) {
                    try {
                        retention.prune(config.retentionDays)
                    } catch (error: CancellationException) {
                        throw error
                    } catch (error: Exception) {
                        target.environment.log.error("聚合数据保留期清理失败", error)
                    }
                    delay(config.retentionSweepIntervalMillis)
                }
            }
        }
        target.monitor.subscribe(ApplicationStopping) { scope.cancel() }
    }
}
