package site.addzero.biz.iot.inspection.point.service.impl
import site.addzero.iot.driver.*

import org.babyfish.jimmer.sql.ast.LikeMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.count
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.koin.core.annotation.Single
import site.addzero.biz.iot.inspection.plan.generated.entity.*
import site.addzero.biz.iot.inspection.point.generated.entity.*
import site.addzero.biz.iot.inspection.route.generated.entity.*
import site.addzero.biz.iot.inspection.task.generated.entity.*
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import site.addzero.platform.persistence.loaded
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/** 在通用 CRUD 保存前补齐巡检点编号。 */
@Single
class PatrolPointMutationImpl(
    private val sqlClient: KSqlClient,
    private val callContextProvider: CallContextProvider,
) : CrudMutationSpi<IotPatrolPoint> {
    override val entityClass = IotPatrolPoint::class

    override fun prepareCreate(entity: IotPatrolPoint): IotPatrolPoint =
        entity.withGeneratedPointNo(::generatePointNo)

    override fun prepareUpsert(entity: IotPatrolPoint): IotPatrolPoint =
        if (entity.isNew()) entity.withGeneratedPointNo(::generatePointNo) else entity

    private fun IotPatrolPoint.isNew(): Boolean {
        val entityId = loaded("id") { id } ?: return true
        val existingCount = sqlClient.createQuery(IotPatrolPoint::class) {
            where(table.id eq entityId)
            callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(count(table))
        }.execute().firstOrNull() ?: 0L
        return existingCount == 0L
    }

    private fun generatePointNo(): String {
        val prefix = LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE)
        val existingCount = sqlClient.createQuery(IotPatrolPoint::class) {
            where(table.pointNo.ilike(prefix, LikeMode.START))
            callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(count(table))
        }.execute().firstOrNull() ?: 0L
        return prefix + "%04d".format(existingCount + 1)
    }
}

internal fun IotPatrolPoint.withGeneratedPointNo(generator: () -> String): IotPatrolPoint {
    val current = loaded("pointNo") { pointNo }
    if (!current.isNullOrBlank()) {
        return this
    }
    return IotPatrolPoint(this) {
        pointNo = generator()
    }
}
