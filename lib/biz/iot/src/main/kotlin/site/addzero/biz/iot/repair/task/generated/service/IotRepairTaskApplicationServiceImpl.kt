package site.addzero.biz.iot.repair.task.generated.service
import site.addzero.iot.driver.*

import site.addzero.biz.iot.repair.service.impl.*
import site.addzero.biz.iot.repair.task.service.impl.*

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.sql.ast.LikeMode
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.babyfish.jimmer.sql.kt.ast.expression.or
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.repair.generated.entity.*
import site.addzero.biz.iot.repair.service.impl.MalfunctionStatusSynchronizer
import site.addzero.biz.iot.repair.task.generated.entity.*
import site.addzero.biz.iot.repair.task.generated.service.FindMyHistoryResponse
import site.addzero.biz.iot.repair.task.generated.service.FindTaskPageResponse
import site.addzero.biz.iot.repair.task.generated.service.IotRepairTaskApplicationService
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.biz.system.user.generated.entity.mobile
import site.addzero.biz.system.user.generated.entity.nickname
import site.addzero.biz.system.user.generated.entity.realname
import site.addzero.biz.system.user.generated.entity.username
import site.addzero.biz.system.user.generated.entity.workNo
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.PageResult
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.persistence.loaded
import site.addzero.util.str.optionalTrim
import java.time.LocalDateTime

/** 维修任务查询、创建和状态流转实现。 */
@Single
internal class IotRepairTaskApplicationServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val notifier: RepairTaskNotifier,
    private val statusSynchronizer: MalfunctionStatusSynchronizer,
    private val callContextProvider: CallContextProvider,
) : IotRepairTaskApplicationService {
    private val context
        get() = callContextProvider.current

    override suspend fun createTask(request: IotRepairTask): IotRepairTask {
        val id = transaction {
            val malfunction = request.loaded("malfunction") { malfunction }?.id
                ?.let(::findMalfunctionRequired)
            val prepared = request.withCreateDefaults(malfunction)
            val task = sqlClient.save(prepared) {
                setMode(SaveMode.INSERT_ONLY)
            }.modifiedEntity
            val handleTime = LocalDateTime.now()
            createRecord(
                taskId = task.id,
                status = IotWorkOrderStatus.PENDING,
                handleContent = null,
                handleFileIds = null,
                repairImages = null,
                handleTime = handleTime,
            )
            notifier.publish(
                taskId = task.id,
                status = IotWorkOrderStatus.PENDING,
                actionText = REPAIR_TASK_CREATED_ACTION_TEXT,
                handleContent = null,
                handleTime = handleTime,
            )
            task.id
        }
        return requireNotNull(findTask(id))
    }

    override suspend fun findTask(id: Long): IotRepairTask? =
        withContext(Dispatchers.IO) {
            val task = sqlClient.createQuery(IotRepairTask::class) {
                where(table.id eq id)
                context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
                select(table.fetch(REPAIR_TASK_FETCHER))
            }.execute().firstOrNull()
            task?.let { value -> enrichTasks(listOf(value)).first() }
        }

    override suspend fun findTaskPage(
        keyword: String?,
        taskStatus: Int?,
        malfunctionId: Long?,
        pageNo: Int?,
        pageSize: Int?,
    ): FindTaskPageResponse {
        val page = findTasks(
            keyword = keyword,
            taskStatus = taskStatus,
            malfunctionId = malfunctionId,
            pageNo = pageNo,
            pageSize = pageSize,
            operatorId = null,
        )
        return FindTaskPageResponse(page.list, page.total)
    }

    override suspend fun findMyHistory(
        keyword: String?,
        taskStatus: Int?,
        malfunctionId: Long?,
        pageNo: Int?,
        pageSize: Int?,
    ): FindMyHistoryResponse {
        val userId = context.userId ?: return FindMyHistoryResponse(emptyList(), 0)
        val page = findTasks(
            keyword = keyword,
            taskStatus = taskStatus,
            malfunctionId = malfunctionId,
            pageNo = pageNo,
            pageSize = pageSize,
            operatorId = userId,
        )
        return FindMyHistoryResponse(page.list, page.total)
    }

    override suspend fun markTaskPending(
        id: Long,
        version: Int,
        handleContent: String?,
    ): Boolean = updateStatus(
        id = id,
        version = version,
        status = IotWorkOrderStatus.PENDING,
        handleContent = handleContent,
    )

    override suspend fun markTaskProcessing(
        id: Long,
        version: Int,
        handleContent: String?,
    ): Boolean = updateStatus(
        id = id,
        version = version,
        status = IotWorkOrderStatus.PROCESSING,
        handleContent = handleContent,
    )

    override suspend fun markTaskCompleted(
        id: Long,
        version: Int,
        handleContent: String?,
        handleFileIds: String?,
        repairImages: String?,
    ): Boolean = updateStatus(
        id = id,
        version = version,
        status = IotWorkOrderStatus.COMPLETED,
        handleContent = handleContent,
        handleFileIds = handleFileIds,
        repairImages = repairImages,
    )

    override suspend fun markTaskCancelled(
        id: Long,
        version: Int,
        handleContent: String?,
    ): Boolean = updateStatus(
        id = id,
        version = version,
        status = IotWorkOrderStatus.CANCELLED,
        handleContent = handleContent,
    )

    private suspend fun updateStatus(
        id: Long,
        version: Int,
        status: IotWorkOrderStatus,
        handleContent: String?,
        handleFileIds: String? = null,
        repairImages: String? = null,
    ): Boolean = transaction {
        requireUserId()
        val existing = sqlClient.findRepairTaskRequired(id, context.visitTenantId)
        val update = IotRepairTask {
            this.id = id
            this.version = version
            workOrderStatus = status
            updater = context.userId?.let { userId -> SystemUser { this.id = userId } }
        }
        val updated = sqlClient.save(update) {
            setMode(SaveMode.UPDATE_ONLY)
        }.totalAffectedRowCount > 0
        if (updated) {
            existing.malfunction?.id?.let(statusSynchronizer::synchronize)
            val handleTime = LocalDateTime.now()
            createRecord(id, status, handleContent, handleFileIds, repairImages, handleTime)
            val actionText = if (status == IotWorkOrderStatus.PENDING) {
                REPAIR_TASK_RETURNED_ACTION_TEXT
            } else {
                REPAIR_TASK_STATUS_CHANGED_ACTION_TEXT
            }
            notifier.publish(id, status, actionText, handleContent, handleTime)
        }
        updated
    }

    private suspend fun findTasks(
        keyword: String?,
        taskStatus: Int?,
        malfunctionId: Long?,
        pageNo: Int?,
        pageSize: Int?,
        operatorId: Long?,
    ): PageResult<IotRepairTask> = withContext(Dispatchers.IO) {
        val statement = sqlClient.createQuery(IotRepairTask::class) {
            taskStatus?.let { value -> where(table.workOrderStatus eq value.toWorkOrderStatus()) }
            malfunctionId?.let { id -> where(table.malfunctionId eq id) }
            keyword.optionalTrim()?.let { value ->
                where(
                    or(
                        table.malfunction.orderNo.ilike(value, LikeMode.ANYWHERE),
                        table.orderNo.ilike(value, LikeMode.ANYWHERE),
                        table.title.ilike(value, LikeMode.ANYWHERE),
                        table.malfunction.faultLocation.ilike(value, LikeMode.ANYWHERE),
                        table.malfunction.faultDescription.ilike(value, LikeMode.ANYWHERE),
                    ),
                )
            }
            operatorId?.let { userId -> where(table.repairRecords { this.operatorId eq userId }) }
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            orderBy(table.id.desc())
            select(table.fetch(REPAIR_TASK_FETCHER))
        }
        val resolvedPageNo = pageNo ?: DEFAULT_PAGE_NO
        val resolvedPageSize = pageSize ?: DEFAULT_PAGE_SIZE
        if (resolvedPageSize == ALL_ROWS_PAGE_SIZE) {
            val rows = statement.execute()
            return@withContext PageResult(enrichTasks(rows), rows.size.toLong())
        }
        val page = statement.fetchPage(resolvedPageNo - 1, resolvedPageSize)
        PageResult(enrichTasks(page.rows), page.totalRowCount)
    }

    private fun enrichTasks(tasks: List<IotRepairTask>): List<IotRepairTask> {
        if (tasks.isEmpty()) {
            return emptyList()
        }
        val taskIds = tasks.map(IotRepairTask::id)
        val records = sqlClient.createQuery(IotRepairTaskRecord::class) {
            where(table.repairTaskId valueIn taskIds)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            orderBy(table.handleTime.desc(), table.createTime.desc(), table.id.desc())
            select(table.fetch(REPAIR_RECORD_FETCHER))
        }.execute()
        val latestByTask = records.distinctBy { record -> record.repairTask?.id }
            .associateBy { record -> record.repairTask?.id }
        return tasks.map { task ->
            IotRepairTask(task) {
                latestRepairRecord = latestByTask[task.id]
            }
        }
    }

    private fun createRecord(
        taskId: Long,
        status: IotWorkOrderStatus,
        handleContent: String?,
        handleFileIds: String?,
        repairImages: String?,
        handleTime: LocalDateTime,
    ) {
        val record = IotRepairTaskRecord {
            repairTask = IotRepairTask { id = taskId }
            operator = context.userId?.let { userId -> SystemUser { id = userId } }
            this.status = status.code.toInt()
            this.handleContent = handleContent
            this.handleFileIds = handleFileIds
            this.repairImages = repairImages
            this.handleTime = handleTime
            tenantId = context.visitTenantId
            creatorId = context.userId
            updaterId = context.userId
        }
        sqlClient.save(record) {
            setMode(SaveMode.INSERT_ONLY)
        }
    }

    private fun IotRepairTask.withCreateDefaults(malfunction: IotMalfunction?): IotRepairTask =
        IotRepairTask(this) {
            if (!ImmutableObjects.isLoaded(this@withCreateDefaults, "orderNo")) {
                orderNo = malfunction?.orderNo
            }
            if (!ImmutableObjects.isLoaded(this@withCreateDefaults, "title")) {
                title = malfunction?.title ?: malfunction?.faultDescription
            }
            if (!ImmutableObjects.isLoaded(this@withCreateDefaults, "device")) {
                device = malfunction?.device
            }
            workOrderStatus = IotWorkOrderStatus.PENDING
            tenantId = context.visitTenantId
            creatorId = context.userId
            updaterId = context.userId
        }

    private fun findMalfunctionRequired(id: Long): IotMalfunction =
        sqlClient.createQuery(IotMalfunction::class) {
            where(table.id eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(TASK_MALFUNCTION_FETCHER))
        }.execute().firstOrNull()
            ?: throw BusinessException(IOT_MALFUNCTION_NOT_EXISTS, "IoT 故障上报不存在")

    private fun requireUserId(): Long =
        context.userId ?: throw AuthorizationException("未登录用户，无法操作维修任务")
}

private fun Int.toWorkOrderStatus(): IotWorkOrderStatus =
    IotWorkOrderStatus.fromCode(toString()) ?: throw ValidationException("工单状态无效")

private const val DEFAULT_PAGE_NO = 1
private const val DEFAULT_PAGE_SIZE = 10
private const val ALL_ROWS_PAGE_SIZE = -1
private const val IOT_MALFUNCTION_NOT_EXISTS = 1_052_016_000
private const val REPAIR_TASK_CREATED_ACTION_TEXT = "创建维修任务"
private const val REPAIR_TASK_RETURNED_ACTION_TEXT = "退单至待处理"
private const val REPAIR_TASK_STATUS_CHANGED_ACTION_TEXT = "维修任务状态变更"
private val TASK_MALFUNCTION_FETCHER: Fetcher<IotMalfunction> = newFetcher(IotMalfunction::class).by {
    allScalarFields()
    device { allScalarFields() }
    reportUser {
        username()
        nickname()
        realname()
        mobile()
        workNo()
    }
}
private val REPAIR_RECORD_FETCHER: Fetcher<IotRepairTaskRecord> = newFetcher(IotRepairTaskRecord::class).by {
    allScalarFields()
    repairTask()
    operator {
        username()
        nickname()
        realname()
        mobile()
        workNo()
    }
}
