package site.addzero.biz.iot.repair.task.service.impl
import site.addzero.iot.driver.*

import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.repair.generated.entity.*
import site.addzero.biz.iot.repair.task.generated.entity.*
import site.addzero.biz.iot.repair.task.generated.service.IotRepairNotificationPublisher
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.entity.id as systemUserId
import site.addzero.biz.system.user.generated.entity.nickname
import site.addzero.biz.system.user.generated.entity.realname
import site.addzero.biz.system.user.generated.entity.tenantId as systemUserTenantId
import site.addzero.biz.system.user.generated.entity.username
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import java.time.LocalDateTime

/** 解析维修任务和用户展示名后发布状态通知。 */
@Single
internal class RepairTaskNotifier(
    private val sqlClient: KSqlClient,
    private val notificationPublisher: IotRepairNotificationPublisher,
    private val callContextProvider: CallContextProvider,
) {
    private val context
        get() = callContextProvider.current

    fun publish(
        taskId: Long,
        status: IotWorkOrderStatus,
        actionText: String,
        handleContent: String?,
        handleTime: LocalDateTime,
    ) {
        val task = sqlClient.findRepairTaskRequired(taskId, context.visitTenantId)
        val creatorId = task.creator?.id
        val displayNames = findUserDisplayNames(setOfNotNull(context.userId, creatorId))
        notificationPublisher.publish(
            task = task,
            status = status,
            actionText = actionText,
            handleContent = handleContent,
            handleTime = handleTime,
            operatorName = context.userId?.let(displayNames::get),
            dispatcherName = creatorId?.let(displayNames::get),
        )
    }

    private fun findUserDisplayNames(userIds: Set<Long>): Map<Long, String> {
        if (userIds.isEmpty()) {
            return emptyMap()
        }
        return sqlClient.createQuery(SystemUser::class) {
            where(table.systemUserId valueIn userIds)
            context.visitTenantId?.let { tenantId -> where(table.systemUserTenantId eq tenantId) }
            select(table.fetch(USER_DISPLAY_FETCHER))
        }.execute().associate { user -> user.id to user.displayName() }
    }
}

internal fun KSqlClient.findRepairTaskRequired(
    id: Long,
    tenantId: Long?,
): IotRepairTask = createQuery(IotRepairTask::class) {
    where(table.id eq id)
    tenantId?.let { value -> where(table.tenantId eq value) }
    select(table.fetch(REPAIR_TASK_FETCHER))
}.execute().firstOrNull()
    ?: throw BusinessException(IOT_REPAIR_TASK_NOT_EXISTS, "IoT 维修任务不存在")

private fun SystemUser.displayName(): String =
    realname?.takeIf(String::isNotBlank)
        ?: nickname?.takeIf(String::isNotBlank)
        ?: username

internal const val IOT_REPAIR_TASK_NOT_EXISTS = 1_052_016_001
internal val REPAIR_TASK_FETCHER: Fetcher<IotRepairTask> = newFetcher(IotRepairTask::class).by {
    allScalarFields()
    creator()
    device { allScalarFields() }
    malfunction {
        allScalarFields()
        device { allScalarFields() }
        reportUser {
            username()
            nickname()
            realname()
            mobile()
            workNo()
            email()
        }
    }
}
private val USER_DISPLAY_FETCHER: Fetcher<SystemUser> = newFetcher(SystemUser::class).by {
    username()
    nickname()
    realname()
}
