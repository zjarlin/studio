package site.addzero.biz.iot.maintenance.generated.service
import site.addzero.iot.driver.*

import site.addzero.biz.iot.maintenance.*




import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.dict.generated.entity.*
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.maintenance.generated.entity.*
import site.addzero.biz.iot.maintenance.task.generated.entity.*
import site.addzero.biz.iot.maintenance.task.generated.dto.IotMaintenanceTaskCompleteInput
import site.addzero.biz.iot.maintenance.task.generated.dto.IotMaintenanceTaskPageInput
import site.addzero.biz.iot.maintenance.task.generated.service.IotMaintenanceNotificationPublisher
import site.addzero.biz.iot.maintenance.generated.service.IotMaintenanceService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.sql.ast.LikeMode
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.count
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.babyfish.jimmer.sql.kt.ast.expression.le
import org.babyfish.jimmer.sql.kt.ast.expression.or
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.device.generated.entity.name as deviceName
import site.addzero.biz.iot.maintenance.generated.service.IotMaintenancePlanService
import site.addzero.biz.iot.maintenance.task.generated.service.IotMaintenanceTaskService
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.biz.system.dict.generated.entity.DictData
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.biz.system.user.generated.entity.mobile
import site.addzero.biz.system.user.generated.entity.nickname
import site.addzero.biz.system.user.generated.entity.realname
import site.addzero.biz.system.user.generated.entity.username
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.PageResult
import site.addzero.platform.core.ValidationException
import site.addzero.platform.lowcode.createResponseFetcher
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.persistence.loaded
import site.addzero.util.str.optionalTrim
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

/** IoT 保养聚合服务。 */
@Single
class IotMaintenanceServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val notificationPublisher: IotMaintenanceNotificationPublisher,
    planService: IotMaintenancePlanService,
    private val taskService: IotMaintenanceTaskService,
    private val callContextProvider: CallContextProvider,
) : IotMaintenanceService {
    private val context
        get() = callContextProvider.current
    private val planResponseFetcher = planService.contract.createResponseFetcher(IotMaintenancePlan::class)
    private val taskResponseFetcher = taskService.contract.createResponseFetcher(IotMaintenanceTask::class)

    override suspend fun createPlan(
        plan: IotMaintenancePlan,
    ): IotMaintenancePlan {
        val saved = transaction {
            validatePlan(plan)
            val prepared = plan.withWriteContext()
            val savedPlan = sqlClient.save(prepared) {
                setMode(SaveMode.INSERT_ONLY)
            }.modifiedEntity
            if (savedPlan.status == ENABLED) {
                createInitialTask(savedPlan)
            }
            savedPlan
        }
        return findPlanResponse(saved.id) ?: saved
    }

    override suspend fun deletePlan(id: Long): Boolean = deletePlans(listOf(id))

    override suspend fun deletePlans(ids: List<Long>): Boolean = transaction {
        if (ids.isEmpty()) {
            return@transaction true
        }
        val visibleIds = findVisiblePlanIds(ids.distinct())
        if (visibleIds.isEmpty()) {
            return@transaction false
        }
        sqlClient.createDelete(IotMaintenanceTask::class) {
            where(table.maintenancePlanId valueIn visibleIds)
        }.execute()
        sqlClient.deleteByIds(IotMaintenancePlan::class, visibleIds).totalAffectedRowCount > 0
    }

    override suspend fun updatePlanStatus(
        id: Long,
        status: Int,
    ): Boolean = transaction {
        if (status != DISABLED && status != ENABLED) {
            throw ValidationException("保养计划状态只能为 0（关闭）或 1（开启）")
        }
        val plan = findPlanRequired(id)
        val update = IotMaintenancePlan {
            this.id = id
            this.status = status
            updaterId = context.userId
            if (status == DISABLED) {
                nextGenerateTime = null
            }
        }
        val updated = sqlClient.save(update) {
            setMode(SaveMode.UPDATE_ONLY)
        }.totalAffectedRowCount > 0
        if (plan.status == DISABLED && status == ENABLED) {
            resumePlan(plan)
        }
        updated
    }

    override suspend fun generateDueTasks(): Int = transaction {
        val now = LocalDateTime.now()
        val plans = sqlClient.createQuery(IotMaintenancePlan::class) {
            where(table.status eq ENABLED)
            where(table.nextGenerateTime le now)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(MAINTENANCE_PLAN_FETCHER))
        }.execute()
        var generatedCount = 0
        plans.forEach { plan ->
            if (plan.periodDays <= 0) {
                return@forEach
            }
            var nextPlannedTime = plan.nextGenerateTime ?: return@forEach
            var latestGeneratedTime: LocalDateTime? = null
            while (!nextPlannedTime.isAfter(now)) {
                if (!existsTask(plan.id, nextPlannedTime)) {
                    saveGeneratedTask(plan, nextPlannedTime)
                    generatedCount++
                }
                latestGeneratedTime = nextPlannedTime
                nextPlannedTime = nextPlannedTime.plusDays(plan.periodDays.toLong())
            }
            latestGeneratedTime?.let { generatedTime ->
                updateScheduleTime(plan.id, generatedTime, nextPlannedTime)
            }
        }
        generatedCount
    }

    override suspend fun markOverdueTasks(): Int = transaction {
        val now = LocalDateTime.now()
        val tasks = sqlClient.createQuery(IotMaintenanceTask::class) {
            where(table.workOrderStatus valueIn OVERDUE_CANDIDATE_STATUSES)
            where(table.overdueTime le now)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(MAINTENANCE_TASK_FETCHER))
        }.execute()
        var updatedCount = 0
        tasks.forEach { task ->
            val affectedRows = sqlClient.createUpdate(IotMaintenanceTask::class) {
                set(table.workOrderStatus, IotWorkOrderStatus.OVERDUE)
                set(table.version, task.version + 1)
                set(table.updaterId, context.userId)
                where(table.id eq task.id)
                where(table.version eq task.version)
                where(table.workOrderStatus eq task.workOrderStatus)
            }.execute()
            if (affectedRows > 0) {
                publishTaskNotification(task.id, MAINTENANCE_TASK_OVERDUE_TEXT)
            }
            updatedCount += affectedRows
        }
        updatedCount
    }

    override suspend fun createTask(
        task: IotMaintenanceTask,
    ): IotMaintenanceTask {
        validateTask(task)
        return createValidatedTask(task)
    }

    private suspend fun createValidatedTask(
        task: IotMaintenanceTask,
    ): IotMaintenanceTask {
        val saved = transaction {
            val prepared = task.withCreateDefaults().withWriteContext()
            val created = sqlClient.save(prepared) {
                setMode(SaveMode.INSERT_ONLY)
            }.modifiedEntity
            publishTaskNotification(created.id, MAINTENANCE_TASK_CREATED_TEXT)
            created
        }
        return findTaskResponse(saved.id) ?: saved
    }

    override suspend fun upsertTask(
        task: IotMaintenanceTask,
    ): IotMaintenanceTask {
        validateTask(task)
        val id = task.loaded("id") { id }
        val isNew = id == null || taskService.findById(id) == null
        if (isNew) {
            return createValidatedTask(task)
        }
        val saved = taskService.upsert(task)
        return findTaskResponse(saved.id) ?: saved
    }

    override suspend fun findTaskPage(
        query: IotMaintenanceTaskPageInput,
    ): PageResult<IotMaintenanceTask> = findTasks(query, completedById = null)

    override suspend fun findMyHistory(
        query: IotMaintenanceTaskPageInput,
    ): PageResult<IotMaintenanceTask> {
        val userId = context.userId ?: return PageResult(emptyList(), 0)
        return findTasks(
            query.copy(taskStatus = IotWorkOrderStatus.COMPLETED, maintenancePlanId = null),
            completedById = userId,
        )
    }

    override suspend fun startTask(
        id: Long,
        version: Int,
    ): Boolean = transaction {
        val userId = requireUserId()
        val task = findTaskRequired(id)
        if (task.workOrderStatus !in STARTABLE_STATUSES || task.startTime != null) {
            throw ValidationException("只有尚未开始的待处理或已逾期任务可以开始")
        }
        val update = IotMaintenanceTask {
            this.id = id
            this.version = version
            if (task.workOrderStatus == IotWorkOrderStatus.PENDING) {
                workOrderStatus = IotWorkOrderStatus.PROCESSING
            }
            startTime = LocalDateTime.now()
            startedBy = SystemUser { this.id = userId }
            updaterId = userId
        }
        val updated = sqlClient.save(update) {
            setMode(SaveMode.UPDATE_ONLY)
        }.totalAffectedRowCount > 0
        if (updated) {
            publishTaskNotification(id, MAINTENANCE_TASK_STARTED_TEXT)
        }
        updated
    }

    override suspend fun completeTask(
        command: IotMaintenanceTaskCompleteInput,
    ): Boolean = transaction {
        val userId = requireUserId()
        val result = command.maintenanceResult.trim()
        if (result.isEmpty()) {
            throw ValidationException("保养结果不能为空")
        }
        val task = findTaskRequired(command.maintenanceTaskId)
        if (task.workOrderStatus !in COMPLETABLE_STATUSES) {
            throw ValidationException("只有处理中的或已逾期的保养任务可以完成")
        }
        val startTime = task.startTime
            ?: throw ValidationException("保养任务缺少实际开始时间，无法完成")
        val now = LocalDateTime.now()
        val update = IotMaintenanceTask {
            id = command.maintenanceTaskId
            version = command.version
            workOrderStatus = IotWorkOrderStatus.COMPLETED
            maintenanceResult = result
            handleContent = command.handleContent
            images = command.images
            videos = command.videos
            durationSeconds = ChronoUnit.SECONDS.between(startTime, now)
            completedBy = SystemUser { id = userId }
            completeTime = now
            updaterId = userId
        }
        val updated = sqlClient.save(update) {
            setMode(SaveMode.UPDATE_ONLY)
        }.totalAffectedRowCount > 0
        if (updated) {
            publishTaskNotification(command.maintenanceTaskId, MAINTENANCE_TASK_COMPLETED_TEXT)
        }
        updated
    }

    private suspend fun findTasks(
        query: IotMaintenanceTaskPageInput,
        completedById: Long?,
    ): PageResult<IotMaintenanceTask> = withContext(Dispatchers.IO) {
        val statement = sqlClient.createQuery(IotMaintenanceTask::class) {
            query.keyword.optionalTrim()?.let { keyword ->
                where(
                    or(
                        table.maintenancePlan.device.deviceName.ilike(keyword, LikeMode.ANYWHERE),
                        table.orderNo.ilike(keyword, LikeMode.ANYWHERE),
                        table.handlerName.ilike(keyword, LikeMode.ANYWHERE),
                    ),
                )
            }
            query.taskStatus?.let { status -> where(table.workOrderStatus eq status) }
            query.maintenancePlanId?.let { planId -> where(table.maintenancePlanId eq planId) }
            completedById?.let { userId -> where(table.completedById eq userId) }
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            if (query.taskStatus == IotWorkOrderStatus.COMPLETED) {
                orderBy(table.completeTime.desc(), table.id.desc())
            } else {
                orderBy(table.plannedTime.desc(), table.id.desc())
            }
            select(table.fetch(taskResponseFetcher))
        }
        if (query.pageSize == -1) {
            val rows = statement.execute()
            return@withContext PageResult(rows, rows.size.toLong())
        }
        val page = statement.fetchPage(query.pageNo - 1, query.pageSize)
        PageResult(page.rows, page.totalRowCount)
    }

    private fun validatePlan(plan: IotMaintenancePlan) {
        if (plan.loaded("device") { device } == null) {
            throw ValidationException("设备不能为空")
        }
        if (plan.loaded("maintenanceType") { maintenanceType }.optionalTrim() == null) {
            throw ValidationException("保养类型不能为空")
        }
        val periodDays = plan.loaded("periodDays") { periodDays }
            ?: throw ValidationException("保养周期不能为空")
        if (periodDays <= 0) {
            throw ValidationException("保养周期必须大于 0 天")
        }
        requireNotBlank(plan.loaded("handlerName") { handlerName }, "负责人不能为空")
        requireNotBlank(plan.loaded("handlerMobile") { handlerMobile }, "负责人联系方式不能为空")
        requireNotBlank(plan.loaded("tools") { tools }, "所需工具与配件不能为空")
        requireNotBlank(plan.loaded("standard") { standard }, "保养标准不能为空")
        requireNotBlank(plan.loaded("notice") { notice }, "注意事项不能为空")
    }

    private suspend fun validateTask(task: IotMaintenanceTask) {
        val planId = task.loaded("maintenancePlan") { maintenancePlan }?.id
            ?: throw ValidationException("保养计划不能为空")
        withContext(Dispatchers.IO) {
            findPlanRequired(planId)
        }
        if (task.loaded("plannedTime") { plannedTime } == null) {
            throw ValidationException("计划保养时间不能为空")
        }
        if (task.loaded("overdueTime") { overdueTime } == null) {
            throw ValidationException("任务逾期时间不能为空")
        }
        requireNotBlank(task.loaded("tools") { tools }, "所需工具与配件不能为空")
        requireNotBlank(task.loaded("standard") { standard }, "保养标准不能为空")
        requireNotBlank(task.loaded("notice") { notice }, "注意事项不能为空")
    }

    private fun createInitialTask(plan: IotMaintenancePlan) {
        val plannedTime = LocalDateTime.now()
        saveGeneratedTask(plan, plannedTime)
        updateScheduleTime(
            planId = plan.id,
            lastGenerateTime = plannedTime,
            nextGenerateTime = plannedTime.plusDays(plan.periodDays.toLong()),
        )
    }

    private fun resumePlan(plan: IotMaintenancePlan) {
        val resumedAt = LocalDateTime.now()
        val nextGenerateTime = resumedAt.plusDays(plan.periodDays.toLong())
        updateScheduleTime(plan.id, resumedAt, nextGenerateTime)
        if (!existsUnfinishedTask(plan.id)) {
            saveGeneratedTask(plan, resumedAt)
        }
    }

    private fun saveGeneratedTask(
        plan: IotMaintenancePlan,
        plannedTime: LocalDateTime,
    ): IotMaintenanceTask {
        val planDevice = plan.device
            ?: throw BusinessException(IOT_MAINTENANCE_PLAN_NOT_EXISTS, "IoT 保养计划关联设备不存在")
        val task = IotMaintenanceTask {
            maintenancePlan = IotMaintenancePlan { id = plan.id }
            this.plannedTime = plannedTime
            overdueTime = plannedTime.plusDays(plan.periodDays.toLong())
            workOrderStatus = IotWorkOrderStatus.PENDING
            title = plan.maintenanceType.optionalTrim() ?: plan.standard.optionalTrim() ?: plan.notice.optionalTrim()
            device = IotDevice { id = planDevice.id }
            handlerName = plan.handlerName
            handlerMobile = plan.handlerMobile
            itemChecklist = plan.itemChecklist
            tools = plan.tools
            standard = plan.standard
            notice = plan.notice
            orderNo = generateTaskOrderNo()
            tenantId = plan.tenantId
            creatorId = context.userId
            updaterId = context.userId
        }
        val saved = sqlClient.save(task) {
            setMode(SaveMode.INSERT_ONLY)
        }.modifiedEntity
        publishTaskNotification(saved.id, MAINTENANCE_TASK_CREATED_TEXT)
        return saved
    }

    private fun publishTaskNotification(taskId: Long, actionText: String) {
        val task = findTaskRequired(taskId)
        val maintenancePlan = task.maintenancePlan
            ?: throw BusinessException(IOT_MAINTENANCE_PLAN_NOT_EXISTS, "IoT 保养计划不存在")
        val maintenanceType = maintenancePlan.maintenanceType
        val maintenanceTypeText = findMaintenanceTypeText(maintenanceType)
        notificationPublisher.publish(task, actionText, maintenanceTypeText)
    }

    private fun findMaintenanceTypeText(maintenanceType: String?): String? {
        val value = maintenanceType.optionalTrim() ?: return null
        return sqlClient.createQuery(DictData::class) {
            where(table.get<String>("dictType") eq MAINTENANCE_TYPE_DICT_CODE)
            where(table.get<String>("value") eq value)
            select(table)
        }.execute().firstOrNull()?.label ?: value
    }

    private fun updateScheduleTime(
        planId: Long,
        lastGenerateTime: LocalDateTime,
        nextGenerateTime: LocalDateTime,
    ) {
        val update = IotMaintenancePlan {
            id = planId
            this.lastGenerateTime = lastGenerateTime
            this.nextGenerateTime = nextGenerateTime
            updaterId = context.userId
        }
        sqlClient.save(update) {
            setMode(SaveMode.UPDATE_ONLY)
        }
    }

    private fun existsUnfinishedTask(planId: Long): Boolean {
        val taskCount = sqlClient.createQuery(IotMaintenanceTask::class) {
            where(table.maintenancePlanId eq planId)
            where(table.workOrderStatus valueIn UNFINISHED_TASK_STATUSES)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(count(table))
        }.execute().firstOrNull() ?: 0L
        return taskCount > 0
    }

    private fun existsTask(
        planId: Long,
        plannedTime: LocalDateTime,
    ): Boolean {
        val taskCount = sqlClient.createQuery(IotMaintenanceTask::class) {
            where(table.maintenancePlanId eq planId)
            where(table.plannedTime eq plannedTime)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(count(table))
        }.execute().firstOrNull() ?: 0L
        return taskCount > 0
    }

    private fun generateTaskOrderNo(): String {
        val prefix = "BYRW-${LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE)}-"
        val existingCount = sqlClient.createQuery(IotMaintenanceTask::class) {
            where(table.orderNo.ilike(prefix, LikeMode.START))
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(count(table))
        }.execute().firstOrNull() ?: 0L
        return prefix + "%04d".format(existingCount + 1)
    }

    private fun IotMaintenanceTask.withCreateDefaults(): IotMaintenanceTask {
        val currentOrderNo = loaded("orderNo") { orderNo }
        val planId = loaded("maintenancePlan") { maintenancePlan }?.id
        val plan = planId?.let(::findPlanRequired)
        val currentStatus = loaded("workOrderStatus") { workOrderStatus }
        return IotMaintenanceTask(this) {
            if (currentOrderNo.isNullOrBlank()) {
                orderNo = generateTaskOrderNo()
            }
            if (currentStatus == null) {
                workOrderStatus = IotWorkOrderStatus.PENDING
            } else if (!ImmutableObjects.isLoaded(this@withCreateDefaults, "workOrderStatus")) {
                workOrderStatus = currentStatus
            }
            if (!ImmutableObjects.isLoaded(this@withCreateDefaults, "title")) {
                title = plan?.maintenanceType.optionalTrim()
                    ?: plan?.standard.optionalTrim()
                    ?: plan?.notice.optionalTrim()
            }
            if (!ImmutableObjects.isLoaded(this@withCreateDefaults, "device")) {
                device = plan?.device?.let { source -> IotDevice { id = source.id } }
            }
        }
    }

    private fun IotMaintenanceTask.withWriteContext(): IotMaintenanceTask =
        IotMaintenanceTask(this) {
            tenantId = context.visitTenantId
            creatorId = context.userId
            updaterId = context.userId
        }

    private fun IotMaintenancePlan.withWriteContext(): IotMaintenancePlan =
        IotMaintenancePlan(this) {
            tenantId = context.visitTenantId
            creatorId = context.userId
            updaterId = context.userId
            if (loaded("status") { status } == null) {
                status = DISABLED
            }
        }

    private fun findVisiblePlanIds(ids: List<Long>): List<Long> =
        sqlClient.createQuery(IotMaintenancePlan::class) {
            where(table.id valueIn ids)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.id)
        }.execute()

    private fun findPlanRequired(id: Long): IotMaintenancePlan =
        sqlClient.createQuery(IotMaintenancePlan::class) {
            where(table.id eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(MAINTENANCE_PLAN_FETCHER))
        }.execute().firstOrNull()
            ?: throw BusinessException(IOT_MAINTENANCE_PLAN_NOT_EXISTS, "IoT 保养计划不存在")

    private fun findTaskRequired(id: Long): IotMaintenanceTask =
        sqlClient.createQuery(IotMaintenanceTask::class) {
            where(table.id eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(MAINTENANCE_TASK_FETCHER))
        }.execute().firstOrNull()
            ?: throw BusinessException(IOT_MAINTENANCE_TASK_NOT_EXISTS, "IoT 保养任务不存在")

    private suspend fun findPlanResponse(id: Long): IotMaintenancePlan? =
        withContext(Dispatchers.IO) {
            sqlClient.createQuery(IotMaintenancePlan::class) {
                where(table.id eq id)
                context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
                select(table.fetch(planResponseFetcher))
            }.execute().firstOrNull()
        }

    private suspend fun findTaskResponse(id: Long): IotMaintenanceTask? =
        withContext(Dispatchers.IO) {
            sqlClient.createQuery(IotMaintenanceTask::class) {
                where(table.id eq id)
                context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
                select(table.fetch(taskResponseFetcher))
            }.execute().firstOrNull()
        }

    private fun requireUserId(): Long =
        context.userId ?: throw AuthorizationException("未登录用户，无法操作保养任务")
}

private fun requireNotBlank(value: String?, message: String) {
    if (value.isNullOrBlank()) {
        throw ValidationException(message)
    }
}

private const val DISABLED = 0
private const val ENABLED = 1
internal const val IOT_MAINTENANCE_PLAN_NOT_EXISTS = 1_052_015_000
private const val IOT_MAINTENANCE_TASK_NOT_EXISTS = 1_052_015_001
private const val MAINTENANCE_TYPE_DICT_CODE = "iot_maintenance_type"
private const val MAINTENANCE_TASK_CREATED_TEXT = "新的保养任务待处理"
private const val MAINTENANCE_TASK_STARTED_TEXT = "保养任务已开始"
private const val MAINTENANCE_TASK_COMPLETED_TEXT = "保养任务已完成"
private const val MAINTENANCE_TASK_OVERDUE_TEXT = "保养任务已逾期"
private val STARTABLE_STATUSES = setOf(IotWorkOrderStatus.PENDING, IotWorkOrderStatus.OVERDUE)
private val COMPLETABLE_STATUSES = setOf(IotWorkOrderStatus.PROCESSING, IotWorkOrderStatus.OVERDUE)
private val OVERDUE_CANDIDATE_STATUSES = listOf(
    IotWorkOrderStatus.PENDING,
    IotWorkOrderStatus.PROCESSING,
)
private val UNFINISHED_TASK_STATUSES = listOf(
    IotWorkOrderStatus.PENDING,
    IotWorkOrderStatus.PROCESSING,
    IotWorkOrderStatus.OVERDUE,
)
private val MAINTENANCE_PLAN_FETCHER: Fetcher<IotMaintenancePlan> = newFetcher(IotMaintenancePlan::class).by {
    allScalarFields()
    device { allScalarFields() }
}
private val MAINTENANCE_TASK_FETCHER: Fetcher<IotMaintenanceTask> = newFetcher(IotMaintenanceTask::class).by {
    allScalarFields()
    device { allScalarFields() }
    maintenancePlan {
        allScalarFields()
        device { allScalarFields() }
    }
    startedBy {
        username()
        nickname()
        realname()
        mobile()
    }
    completedBy {
        username()
        nickname()
        realname()
        mobile()
    }
}
