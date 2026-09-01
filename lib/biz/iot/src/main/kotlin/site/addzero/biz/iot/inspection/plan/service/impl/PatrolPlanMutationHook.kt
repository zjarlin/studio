package site.addzero.biz.iot.inspection.plan.service.impl
import site.addzero.iot.driver.*

import org.babyfish.jimmer.kt.isLoaded
import org.babyfish.jimmer.sql.DraftInterceptor
import org.babyfish.jimmer.sql.ast.LikeMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.count
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.koin.core.annotation.Single
import org.koin.mp.KoinPlatform
import site.addzero.biz.iot.inspection.plan.generated.entity.*
import site.addzero.platform.core.CallContextProvider
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/** 保存巡检计划前补齐计划编号。 */
@Single
class PatrolPlanMutationHook(
    private val callContextProvider: CallContextProvider,
) : DraftInterceptor<IotPatrolPlan, IotPatrolPlanDraft> {
    /** 拦截器先于 SQL 客户端装配，首次保存时再解析客户端以避免循环依赖。 */
    private val sqlClient by lazy { KoinPlatform.getKoin().get<KSqlClient>() }

    override fun beforeSave(draft: IotPatrolPlanDraft, original: IotPatrolPlan?) {
        draft.applyGeneratedPlanNo(original, ::generatePlanNo)
    }

    private fun generatePlanNo(): String {
        val prefix = LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE)
        val existingCount = sqlClient.createQuery(IotPatrolPlan::class) {
            where(table.planNo.ilike(prefix, LikeMode.START))
            callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(count(table))
        }.execute().firstOrNull() ?: 0L
        return prefix + "%04d".format(existingCount + 1)
    }
}

internal fun IotPatrolPlanDraft.applyGeneratedPlanNo(
    original: IotPatrolPlan?,
    generator: () -> String,
) {
    if (original != null) {
        return
    }
    val current = if (isLoaded(this, IotPatrolPlanDraft::planNo)) planNo else null
    if (!current.isNullOrBlank()) {
        return
    }
    planNo = generator()
}
