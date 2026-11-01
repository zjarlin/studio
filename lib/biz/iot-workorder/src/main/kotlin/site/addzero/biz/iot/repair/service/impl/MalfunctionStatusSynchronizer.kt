package site.addzero.biz.iot.repair.service.impl
import site.addzero.iot.driver.*

import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.iot.repair.generated.entity.IotMalfunction
import site.addzero.biz.iot.repair.generated.entity.id
import site.addzero.biz.iot.repair.generated.entity.updaterId
import site.addzero.biz.iot.repair.generated.entity.workOrderStatus
import site.addzero.biz.iot.repair.task.generated.entity.IotRepairTask
import site.addzero.biz.iot.repair.task.generated.entity.malfunctionId
import site.addzero.biz.iot.repair.task.generated.entity.tenantId
import site.addzero.biz.iot.repair.task.generated.entity.workOrderStatus
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.platform.core.CallContextProvider

/** 根据维修任务统一维护故障上报状态。 */
@Single
internal class MalfunctionStatusSynchronizer(
    private val sqlClient: KSqlClient,
    private val callContextProvider: CallContextProvider,
) {
    private val context
        get() = callContextProvider.current

    fun synchronize(malfunctionId: Long) {
        val statuses = sqlClient.createQuery(IotRepairTask::class) {
            where(table.malfunctionId eq malfunctionId)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.workOrderStatus)
        }.execute().filterNotNull()
        update(malfunctionId, statuses.resolveMalfunctionStatus())
    }

    fun update(
        malfunctionId: Long,
        status: IotWorkOrderStatus,
    ) {
        val entity = IotMalfunction {
            id = malfunctionId
            workOrderStatus = status
            updaterId = context.userId
        }
        sqlClient.save(entity) {
            setMode(SaveMode.UPDATE_ONLY)
        }
    }
}

private fun List<IotWorkOrderStatus>.resolveMalfunctionStatus(): IotWorkOrderStatus = when {
    isEmpty() -> IotWorkOrderStatus.PENDING
    all { status -> status == IotWorkOrderStatus.COMPLETED } -> IotWorkOrderStatus.COMPLETED
    all { status -> status == IotWorkOrderStatus.CANCELLED } -> IotWorkOrderStatus.CANCELLED
    any { status -> status == IotWorkOrderStatus.PROCESSING || status == IotWorkOrderStatus.OVERDUE } ->
        IotWorkOrderStatus.PROCESSING
    else -> IotWorkOrderStatus.PENDING
}
