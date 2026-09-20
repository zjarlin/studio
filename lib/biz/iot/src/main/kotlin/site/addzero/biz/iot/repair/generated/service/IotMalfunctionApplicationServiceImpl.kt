package site.addzero.biz.iot.repair.generated.service
import site.addzero.iot.driver.*

import site.addzero.biz.iot.repair.service.impl.*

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
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.repair.generated.entity.*
import site.addzero.biz.iot.repair.generated.service.FindMalfunctionPageResponse
import site.addzero.biz.iot.repair.generated.service.IotMalfunctionApplicationService
import site.addzero.biz.iot.repair.task.generated.entity.*
import site.addzero.biz.iot.repair.task.service.impl.RepairTaskNotifier
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.biz.system.user.generated.entity.email
import site.addzero.biz.system.user.generated.entity.mobile
import site.addzero.biz.system.user.generated.entity.nickname
import site.addzero.biz.system.user.generated.entity.realname
import site.addzero.biz.system.user.generated.entity.username
import site.addzero.biz.system.user.generated.entity.workNo
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.persistence.loaded
import site.addzero.util.str.optionalTrim
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

/** 故障上报查询、创建和状态流转实现。 */
@Single
internal class IotMalfunctionApplicationServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val notifier: RepairTaskNotifier,
    private val statusSynchronizer: MalfunctionStatusSynchronizer,
    private val callContextProvider: CallContextProvider,
) : IotMalfunctionApplicationService {
    private val context
        get() = callContextProvider.current

    override suspend fun createMalfunction(request: IotMalfunction): IotMalfunction {
        val id = transaction {
            validateMalfunction(request)
            val prepared = request.withCreateDefaults()
            val malfunction = sqlClient.save(prepared) {
                setMode(SaveMode.INSERT_ONLY)
            }.modifiedEntity
            val task = malfunction.toRepairTask()
            val savedTask = sqlClient.save(task) {
                setMode(SaveMode.INSERT_ONLY)
            }.modifiedEntity
            notifier.publish(
                taskId = savedTask.id,
                status = IotWorkOrderStatus.PENDING,
                actionText = REPAIR_TASK_CREATED_ACTION_TEXT,
                handleContent = null,
                handleTime = LocalDateTime.now(),
            )
            malfunction.id
        }
        return requireNotNull(findMalfunction(id))
    }

    override suspend fun findMalfunction(id: Long): IotMalfunction? =
        withContext(Dispatchers.IO) {
            val entity = sqlClient.createQuery(IotMalfunction::class) {
                where(table.id eq id)
                context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
                select(table.fetch(MALFUNCTION_FETCHER))
            }.execute().firstOrNull()
            entity?.withResolvedStatus()
        }

    override suspend fun findMalfunctionPage(
        keyword: String?,
        pageNo: Int?,
        pageSize: Int?,
    ): FindMalfunctionPageResponse = withContext(Dispatchers.IO) {
        val statement = sqlClient.createQuery(IotMalfunction::class) {
            keyword.optionalTrim()?.let { value ->
                where(
                    or(
                        table.orderNo.ilike(value, LikeMode.ANYWHERE),
                        table.faultLocation.ilike(value, LikeMode.ANYWHERE),
                        table.faultDescription.ilike(value, LikeMode.ANYWHERE),
                    ),
                )
            }
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            orderBy(table.id.desc())
            select(table.fetch(MALFUNCTION_FETCHER))
        }
        val resolvedPageNo = pageNo ?: DEFAULT_PAGE_NO
        val resolvedPageSize = pageSize ?: DEFAULT_PAGE_SIZE
        if (resolvedPageSize == ALL_ROWS_PAGE_SIZE) {
            val rows = statement.execute().map { entity -> entity.withResolvedStatus() }
            return@withContext FindMalfunctionPageResponse(rows, rows.size.toLong())
        }
        val page = statement.fetchPage(resolvedPageNo - 1, resolvedPageSize)
        FindMalfunctionPageResponse(
            list = page.rows.map { entity -> entity.withResolvedStatus() },
            total = page.totalRowCount,
        )
    }

    override suspend fun markMalfunctionPending(id: Long): Boolean =
        updateStatus(id, IotWorkOrderStatus.PENDING)

    override suspend fun markMalfunctionProcessing(id: Long): Boolean =
        updateStatus(id, IotWorkOrderStatus.PROCESSING)

    override suspend fun markMalfunctionProcessed(id: Long): Boolean =
        updateStatus(id, IotWorkOrderStatus.COMPLETED)

    override suspend fun markMalfunctionCancelled(id: Long): Boolean =
        updateStatus(id, IotWorkOrderStatus.CANCELLED)

    private suspend fun updateStatus(
        id: Long,
        status: IotWorkOrderStatus,
    ): Boolean = transaction {
        findMalfunctionRequired(id)
        val tasks = sqlClient.createQuery(IotRepairTask::class) {
            where(table.malfunctionId eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table)
        }.execute()
        if (tasks.isEmpty()) {
            return@transaction false
        }
        val updates = tasks.map { task -> task.toStatusUpdate(status) }
        val updated = sqlClient.saveEntities(updates) {
            setMode(SaveMode.UPDATE_ONLY)
        }.totalAffectedRowCount > 0
        if (updated) {
            statusSynchronizer.update(id, status)
            notifier.publish(
                taskId = tasks.first().id,
                status = status,
                actionText = REPAIR_TASK_STATUS_CHANGED_ACTION_TEXT,
                handleContent = null,
                handleTime = LocalDateTime.now(),
            )
        }
        updated
    }

    private fun IotMalfunction.withCreateDefaults(): IotMalfunction = IotMalfunction(this) {
        if (loaded("orderNo") { orderNo }.isNullOrBlank()) {
            orderNo = generateOrderNo()
        }
        if (loaded("reportingTime") { reportingTime } == null) {
            reportingTime = LocalDateTime.now()
        }
        if (loaded("reportUser") { reportUser } == null) {
            context.userId?.let { userId -> reportUser = SystemUser { id = userId } }
        }
        if (!ImmutableObjects.isLoaded(this@withCreateDefaults, "title")) {
            title = this@withCreateDefaults.faultDescription
        }
        if (!ImmutableObjects.isLoaded(this@withCreateDefaults, "workOrderStatus")) {
            workOrderStatus = IotWorkOrderStatus.PENDING
        }
        tenantId = context.visitTenantId
        creatorId = context.userId
        updaterId = context.userId
    }

    private fun IotMalfunction.toRepairTask(): IotRepairTask = IotRepairTask {
        malfunction = IotMalfunction { id = this@toRepairTask.id }
        orderNo = this@toRepairTask.orderNo
        title = this@toRepairTask.title
        device = this@toRepairTask.device
        workOrderStatus = IotWorkOrderStatus.PENDING
        tenantId = context.visitTenantId
        creatorId = context.userId
        updaterId = context.userId
    }

    private fun IotRepairTask.toStatusUpdate(status: IotWorkOrderStatus): IotRepairTask = IotRepairTask {
        id = this@toStatusUpdate.id
        version = this@toStatusUpdate.version
        workOrderStatus = status
        updaterId = context.userId
    }

    private fun IotMalfunction.withResolvedStatus(): IotMalfunction {
        val statuses = repairTasks.mapNotNull(IotRepairTask::workOrderStatus)
        val resolved = when {
            statuses.isEmpty() -> IotWorkOrderStatus.PENDING
            statuses.all { status -> status == IotWorkOrderStatus.COMPLETED } -> IotWorkOrderStatus.COMPLETED
            statuses.all { status -> status == IotWorkOrderStatus.CANCELLED } -> IotWorkOrderStatus.CANCELLED
            statuses.any { status ->
                status == IotWorkOrderStatus.PROCESSING || status == IotWorkOrderStatus.OVERDUE
            } -> IotWorkOrderStatus.PROCESSING
            else -> IotWorkOrderStatus.PENDING
        }
        return IotMalfunction(this) {
            workOrderStatus = resolved
        }
    }

    private fun validateMalfunction(entity: IotMalfunction) {
        requireNotBlank(entity.loaded("faultType") { faultType }, "故障类型不能为空")
        requireNotBlank(entity.loaded("faultLocation") { faultLocation }, "故障位置不能为空")
        requireNotBlank(entity.loaded("urgentStatus") { urgentStatus }, "紧急状态不能为空")
        requireNotBlank(entity.loaded("faultDescription") { faultDescription }, "故障描述不能为空")
    }

    private fun generateOrderNo(): String {
        val prefix = "WXGD-${LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE)}-"
        val count = sqlClient.createQuery(IotMalfunction::class) {
            where(table.orderNo.ilike(prefix, LikeMode.START))
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(org.babyfish.jimmer.sql.kt.ast.expression.count(table))
        }.execute().firstOrNull() ?: 0L
        return prefix + "%04d".format(count + 1)
    }

    private fun findMalfunctionRequired(id: Long): IotMalfunction =
        sqlClient.createQuery(IotMalfunction::class) {
            where(table.id eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(MALFUNCTION_FETCHER))
        }.execute().firstOrNull()
            ?: throw BusinessException(IOT_MALFUNCTION_NOT_EXISTS, "IoT 故障上报不存在")
}

private fun requireNotBlank(value: String?, message: String) {
    if (value.isNullOrBlank()) {
        throw ValidationException(message)
    }
}

private const val DEFAULT_PAGE_NO = 1
private const val DEFAULT_PAGE_SIZE = 10
private const val ALL_ROWS_PAGE_SIZE = -1
private const val IOT_MALFUNCTION_NOT_EXISTS = 1_052_016_000
private const val REPAIR_TASK_CREATED_ACTION_TEXT = "创建维修任务"
private const val REPAIR_TASK_STATUS_CHANGED_ACTION_TEXT = "维修任务状态变更"
private val MALFUNCTION_FETCHER: Fetcher<IotMalfunction> = newFetcher(IotMalfunction::class).by {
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
    repairTasks { allScalarFields() }
}
