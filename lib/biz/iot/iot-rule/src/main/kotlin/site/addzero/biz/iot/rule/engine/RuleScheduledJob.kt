package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ScheduledJob
import java.time.Instant

@Single
class RuleScheduledJob(
    private val store: RuleEngineStore,
    private val service: RuleEngineService,
    private val context: CallContextProvider,
) : ScheduledJob {
    override val schedule: String = "*/30 * * * * * 480o"

    override suspend fun execute() {
        val now = Instant.now()
        // 调度线程没有 HTTP 请求上下文，current.visitTenantId 恒为 null。
        // activeVersions / 设备查询 / 告警落库都按 database.tenantId 过滤，
        // 因此必须逐租户建立上下文，否则带 tenant_id 的规则永远查不到、也不会触发。
        store.activeTenantIds().forEach { tenantId ->
            context.withCallContext(null, tenantId) {
                store.activeVersions().forEach { version ->
                    service.runPublished(version, now)
                }
            }
        }
    }
}
