package site.addzero.biz.iot.inspection.task.generated.service
import site.addzero.iot.driver.*

import site.addzero.biz.iot.inspection.plan.generated.entity.*
import site.addzero.biz.iot.inspection.point.generated.entity.*
import site.addzero.biz.iot.inspection.route.generated.entity.*
import site.addzero.biz.iot.inspection.task.generated.entity.*
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.count
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ge
import org.babyfish.jimmer.sql.kt.ast.expression.le
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.inspection.task.generated.service.IotPatrolTaskApplicationService
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.biz.system.user.generated.entity.by
import site.addzero.biz.system.user.generated.entity.id as userEntityId
import site.addzero.biz.system.user.generated.entity.nickname
import site.addzero.biz.system.user.generated.entity.realname
import site.addzero.biz.system.user.generated.entity.tenantId as userTenantId
import site.addzero.biz.system.user.generated.entity.username
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.persistence.loaded
import site.addzero.util.str.optionalTrim
import java.time.LocalDateTime

/** 巡检任务中无法由元数据安全推导的统计和状态流转规则。 */
@Single
class PatrolTaskServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val callContextProvider: CallContextProvider,
) : IotPatrolTaskApplicationService {
    private val context
        get() = callContextProvider.current

    override suspend fun statistics(
        projectId: Long?,
        deviceId: Long?,
        createTimeStart: LocalDateTime?,
        createTimeEnd: LocalDateTime?,
    ): Map<String, Long> = withContext(Dispatchers.IO) {
        val rows = sqlClient.createQuery(IotPatrolTask::class) {
            projectId?.let { value -> where(table.projectId eq value) }
            deviceId?.let { value -> where(table.deviceId eq value) }
            createTimeStart?.let { value -> where(table.createTime ge value) }
            createTimeEnd?.let { value -> where(table.createTime le value) }
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            groupBy(table.workOrderStatus)
            select(table.workOrderStatus, count(table))
        }.execute()
        val countByStatus = rows.associate { row -> row._1 to row._2 }
        linkedMapOf<String, Long>().apply {
            put("total", rows.sumOf { row -> row._2 })
            IotWorkOrderStatus.entries.forEach { status ->
                put(status.name, countByStatus[status] ?: 0L)
            }
        }
    }

    override suspend fun start(id: Long): Boolean = transaction {
        val existing = findTaskRequired(id)
        requireMutableStatus(existing.workOrderStatus)
        val userId = existing.handlerId ?: requireUserId()
        val userName = existing.handlerName ?: findUserDisplayName(userId)
        val update = IotPatrolTask {
            this.id = id
            workOrderStatus = IotWorkOrderStatus.PROCESSING
            handlerId = userId
            handlerName = userName
            updaterId = context.userId
        }
        sqlClient.save(update) {
            setMode(SaveMode.UPDATE_ONLY)
        }.totalAffectedRowCount > 0
    }

    override suspend fun complete(task: IotPatrolTask): Boolean =
        transaction {
            val id = task.loadedId()
                ?: throw BusinessException(IOT_PATROL_TASK_NOT_EXISTS, "IoT 巡检任务不存在")
            val existing = findTaskRequired(id)
            requireMutableStatus(existing.workOrderStatus)
            val userId = task.loaded("handlerId") { handlerId } ?: existing.handlerId ?: requireUserId()
            val userName = task.loaded("handlerName") { handlerName }
                ?: existing.handlerName
                ?: findUserDisplayName(userId)
            val update = IotPatrolTask {
                this.id = id
                workOrderStatus = IotWorkOrderStatus.COMPLETED
                handlerId = userId
                handlerName = userName
                handlerMobile = task.loaded("handlerMobile") { handlerMobile } ?: existing.handlerMobile
                handleContent = task.loaded("handleContent") { handleContent }
                handleFileIds = task.loaded("handleFileIds") { handleFileIds }
                handleTime = task.loaded("handleTime") { handleTime } ?: LocalDateTime.now()
                longitude = task.loaded("longitude") { longitude }
                latitude = task.loaded("latitude") { latitude }
                locationName = task.loaded("locationName") { locationName } ?: existing.locationName
                updaterId = context.userId
            }
            sqlClient.save(update) {
                setMode(SaveMode.UPDATE_ONLY)
            }.totalAffectedRowCount > 0
        }

    private fun findTaskRequired(id: Long): IotPatrolTask =
        sqlClient.createQuery(IotPatrolTask::class) {
            where(table.id eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(PATROL_TASK_OPERATION_FETCHER))
        }.execute().firstOrNull()
            ?: throw BusinessException(IOT_PATROL_TASK_NOT_EXISTS, "IoT 巡检任务不存在")

    private fun requireMutableStatus(status: IotWorkOrderStatus?) {
        if (status == IotWorkOrderStatus.COMPLETED || status == IotWorkOrderStatus.CANCELLED) {
            throw BusinessException(IOT_PATROL_TASK_STATUS_INVALID, "巡检任务状态不允许当前操作")
        }
    }

    private fun requireUserId(): Long =
        context.userId ?: throw AuthorizationException("登录用户不存在")

    private fun findUserDisplayName(userId: Long): String? =
        sqlClient.createQuery(SystemUser::class) {
            where(table.userEntityId eq userId)
            context.visitTenantId?.let { tenantId -> where(table.userTenantId eq tenantId) }
            select(table.fetch(USER_NAME_FETCHER))
        }.execute().firstOrNull()?.let { user ->
            user.nickname.optionalTrim() ?: user.realname.optionalTrim() ?: user.username
        }
}

private fun IotPatrolTask.loadedId(): Long? = loaded("id") { id }

private const val IOT_PATROL_TASK_NOT_EXISTS = 1_052_013_000
private const val IOT_PATROL_TASK_STATUS_INVALID = 1_052_013_002
private val PATROL_TASK_OPERATION_FETCHER: Fetcher<IotPatrolTask> = newFetcher(IotPatrolTask::class).by {
    allScalarFields()
}
private val USER_NAME_FETCHER: Fetcher<SystemUser> = newFetcher(SystemUser::class).by {
    username()
    nickname()
    realname()
}
