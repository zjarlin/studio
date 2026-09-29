package site.addzero.biz.iot.inspection.task.service.impl
import site.addzero.iot.driver.*

import org.babyfish.jimmer.ImmutableObjects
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
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import site.addzero.platform.persistence.loaded
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/** 在通用 CRUD 保存前补齐巡检任务编号和初始状态。 */
@Single
class PatrolTaskMutationImpl(
    private val sqlClient: KSqlClient,
    private val callContextProvider: CallContextProvider,
) : CrudMutationSpi<IotPatrolTask> {
    override val entityClass = IotPatrolTask::class

    override fun prepareCreate(entity: IotPatrolTask): IotPatrolTask =
        entity.withSaveDefaults(defaultStatus = true, orderNoGenerator = ::generateOrderNo)

    override fun prepareUpsert(entity: IotPatrolTask): IotPatrolTask {
        val isNew = entity.isNew()
        val orderNoGenerator = if (isNew) ::generateOrderNo else null
        return entity.withSaveDefaults(
            defaultStatus = isNew,
            orderNoGenerator = orderNoGenerator,
        )
    }

    override fun prepareUpdate(entity: IotPatrolTask): IotPatrolTask =
        entity.withSaveDefaults(defaultStatus = false)

    private fun IotPatrolTask.isNew(): Boolean {
        val entityId = loaded("id") { id } ?: return true
        val existingCount = sqlClient.createQuery(IotPatrolTask::class) {
            where(table.id eq entityId)
            callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(count(table))
        }.execute().firstOrNull() ?: 0L
        return existingCount == 0L
    }

    private fun generateOrderNo(): String {
        val prefix = "XJRW-${LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE)}-"
        val existingCount = sqlClient.createQuery(IotPatrolTask::class) {
            where(table.orderNo.ilike(prefix, LikeMode.START))
            callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(count(table))
        }.execute().firstOrNull() ?: 0L
        return prefix + "%04d".format(existingCount + 1)
    }
}

internal fun IotPatrolTask.withSaveDefaults(
    defaultStatus: Boolean,
    orderNoGenerator: (() -> String)? = null,
): IotPatrolTask = IotPatrolTask(this) {
    this@withSaveDefaults.resolveOrderNo(orderNoGenerator)?.let { value -> orderNo = value }
    if (!ImmutableObjects.isLoaded(this@withSaveDefaults, "workOrderStatus")) {
        IotWorkOrderStatus.PENDING.takeIf { defaultStatus }?.let { status -> workOrderStatus = status }
    }
}

private fun IotPatrolTask.resolveOrderNo(orderNoGenerator: (() -> String)?): String? {
    if (ImmutableObjects.isLoaded(this, "orderNo")) {
        return orderNoGenerator?.takeIf { orderNo.isNullOrBlank() }?.invoke()
    }
    return orderNoGenerator?.invoke()
}
