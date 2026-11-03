package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import site.addzero.platform.core.ScheduledJob
import java.time.Instant

@Single
class RuleScheduledJob(
    private val store: RuleEngineStore,
    private val service: RuleEngineService,
) : ScheduledJob {
    override val schedule: String = "*/30 * * * * * 480o"

    override suspend fun execute() {
        val now = Instant.now()
        store.activeVersions().forEach { version ->
            service.runPublished(version, now)
        }
    }
}
