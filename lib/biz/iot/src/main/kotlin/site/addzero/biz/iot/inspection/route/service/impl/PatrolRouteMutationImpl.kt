package site.addzero.biz.iot.inspection.route.service.impl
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

/** 在通用 CRUD 保存前补齐巡检路线编号。 */
@Single
class PatrolRouteMutationImpl(
    private val sqlClient: KSqlClient,
    private val callContextProvider: CallContextProvider,
) : CrudMutationSpi<IotPatrolRoute> {
    override val entityClass = IotPatrolRoute::class

    override fun prepareCreate(entity: IotPatrolRoute): IotPatrolRoute =
        entity.withGeneratedRouteNo(::generateRouteNo)

    override fun prepareUpsert(entity: IotPatrolRoute): IotPatrolRoute =
        if (entity.isNew()) entity.withGeneratedRouteNo(::generateRouteNo) else entity

    private fun IotPatrolRoute.isNew(): Boolean {
        val entityId = loaded("id") { id } ?: return true
        val existingCount = sqlClient.createQuery(IotPatrolRoute::class) {
            where(table.id eq entityId)
            callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(count(table))
        }.execute().firstOrNull() ?: 0L
        return existingCount == 0L
    }

    private fun generateRouteNo(): String {
        val prefix = LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE)
        val existingCount = sqlClient.createQuery(IotPatrolRoute::class) {
            where(table.routeNo.ilike(prefix, LikeMode.START))
            callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(count(table))
        }.execute().firstOrNull() ?: 0L
        return prefix + "%04d".format(existingCount + 1)
    }
}

internal fun IotPatrolRoute.withGeneratedRouteNo(generator: () -> String): IotPatrolRoute {
    val current = loaded("routeNo") { routeNo }
    if (!current.isNullOrBlank()) {
        return this
    }
    return IotPatrolRoute(this) {
        routeNo = generator()
    }
}
