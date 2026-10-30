package site.addzero.starter.scada

import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStarted
import io.ktor.server.application.ApplicationStopping
import kotlinx.coroutines.CoroutineName
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.koin.core.annotation.Single
import site.addzero.biz.iot.scada.ScadaVariableRuntime
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseStarter

/** 浏览器服务端与内嵌 SQLite 后端共用同一变量运行生命周期。 */
@Single
class ScadaVariableStarter(
    private val runtime: ScadaVariableRuntime,
    private val config: ScadaHostConfigSpi,
) : AppStarter {
    override val order = 215
    override val dependsOn = setOf(DatabaseStarter::class)
    override val enabled get() = config.variableRuntimeEnabled

    override fun install(target: Application) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + CoroutineName("scada-variables"))
        target.monitor.subscribe(ApplicationStarted) { scope.launch { runtime.run() } }
        target.monitor.subscribe(ApplicationStopping) { scope.cancel() }
    }
}
