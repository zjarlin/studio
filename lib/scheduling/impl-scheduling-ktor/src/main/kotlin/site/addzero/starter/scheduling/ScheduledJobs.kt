package site.addzero.starter.scheduling

import dev.inmo.krontab.createSimpleScheduler
import dev.inmo.krontab.doInfinity
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStarted
import io.ktor.server.application.ApplicationStopped
import io.ktor.server.config.ApplicationConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineName
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.koin.core.Koin
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.ktor.ext.getKoin
import site.addzero.platform.core.ScheduledJob
import site.addzero.platform.persistence.PostgresAdvisoryLock
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseConfigSpi
import site.addzero.starter.database.DatabaseStarter

@Module
@Configuration
@ComponentScan("site.addzero.starter.scheduling")
class ScheduledJobsStarterKoinModule

/**
 * 周期任务 starter 配置 SPI。
 */
interface ScheduledJobsConfigSpi {
    val enabled: Boolean
}

@Single
class ApplicationConfigScheduledJobsConfigSpi(
    private val config: ApplicationConfig,
    private val databaseConfig: DatabaseConfigSpi,
) : ScheduledJobsConfigSpi {
    override val enabled: Boolean
        get() = databaseConfig.enabled &&
            config.boolean("app.scheduledJobs.enabled", false)

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)

    private fun ApplicationConfig.boolean(path: String, defaultValue: Boolean): Boolean {
        val value = valueOrNull(path) ?: return defaultValue
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }
}

@Named("scheduledJobsStarter")
@Single
class ScheduledJobsStarter(
    private val config: ScheduledJobsConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 200

    override val dependsOn = setOf(DatabaseStarter::class)

    override val enabled: Boolean
        get() = config.enabled

    override fun install(target: Application) {
        target.configureScheduledJobs(target.getKoin())
    }
}

/** 在 Ktor 生命周期内启动所有周期任务。 */
fun Application.configureScheduledJobs(koin: Koin) {
    val advisoryLock = koin.get<PostgresAdvisoryLock>()
    val scheduledJobs = koin.getAll<ScheduledJob>()
        .sortedBy { job -> job::class.simpleName }
        .map { job -> job to createSimpleScheduler(job.schedule) }
    if (scheduledJobs.isEmpty()) {
        return
    }
    val scope = CoroutineScope(
        SupervisorJob() + Dispatchers.Default + CoroutineName("scheduled-jobs"),
    )
    monitor.subscribe(ApplicationStarted) {
        scheduledJobs.forEach { (job, scheduler) ->
            scope.launch(CoroutineName(job::class.simpleName ?: "scheduled-job")) {
                scheduler.doInfinity {
                    val lockKey = job::class.qualifiedName ?: job::class.simpleName ?: "scheduled-job"
                    advisoryLock.tryExecute(lockKey) {
                        executeScheduledJob(job)
                    }
                }
            }
        }
    }
    monitor.subscribe(ApplicationStopped) {
        scope.cancel()
    }
}

private suspend fun Application.executeScheduledJob(job: ScheduledJob) {
    try {
        job.execute()
    } catch (exception: CancellationException) {
        throw exception
    } catch (exception: Exception) {
        environment.log.error("周期任务执行失败: ${job::class.qualifiedName}", exception)
    }
}
