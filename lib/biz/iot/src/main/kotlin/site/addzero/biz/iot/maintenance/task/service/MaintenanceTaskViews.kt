package site.addzero.biz.iot.maintenance.task.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.LikeMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.*
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.device.generated.entity.*
import site.addzero.biz.iot.maintenance.generated.entity.*
import site.addzero.biz.iot.maintenance.task.generated.entity.*
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.PageResult
import site.addzero.platform.core.ValidationException
import java.time.LocalDateTime

/** 任务详情只暴露页面所需字段，避免返回用户敏感字段和完整资产配置。 */
data class MaintenanceTaskView(
    val id: String,
    val maintenancePlanId: String?,
    val orderNo: String?,
    val planName: String?,
    val deviceName: String?,
    val deviceLocation: String?,
    val createTime: LocalDateTime,
    val plannedTime: LocalDateTime,
    val overdueTime: LocalDateTime,
    val completeTime: LocalDateTime?,
    val handlerName: String?,
    val handlerMobile: String?,
    val workOrderStatus: String?,
    val statusName: String?,
    val maintenanceResult: String?,
    val images: List<String>,
    val itemChecklist: List<String>,
    val tools: String?,
    val standard: String?,
    val notice: String?,
    val version: Int,
)

/** 详情和历史始终在当前租户内查询；历史按所属计划关联，不能使用“我的历史”代替。 */
@Single
class MaintenanceTaskViews(
    private val sqlClient: KSqlClient,
    private val contextProvider: CallContextProvider,
) {
    suspend fun detail(id: Long): MaintenanceTaskView = withContext(Dispatchers.IO) {
        requireTask(id).toView()
    }

    suspend fun page(keyword: String?, status: String?, pageNo: Int, pageSize: Int): PageResult<MaintenanceTaskView> =
        withContext(Dispatchers.IO) {
            validatePage(pageNo, pageSize)
            val taskStatus = status?.takeIf { it.isNotBlank() }?.let {
                IotWorkOrderStatus.fromCode(it) ?: throw ValidationException("无效的保养任务状态")
            }
            val page = sqlClient.createQuery(IotMaintenanceTask::class) {
                contextProvider.current.visitTenantId?.let { where(table.tenantId eq it) }
                keyword?.trim()?.takeIf { it.isNotEmpty() }?.let {
                    where(or(table.orderNo.ilike(it, LikeMode.ANYWHERE),
                        table.maintenancePlan.device.name.ilike(it, LikeMode.ANYWHERE),
                        table.device.name.ilike(it, LikeMode.ANYWHERE),
                        table.handlerName.ilike(it, LikeMode.ANYWHERE)))
                }
                taskStatus?.let { where(table.workOrderStatus eq it) }
                orderBy(table.plannedTime.desc(), table.id.desc())
                select(table.fetch(TASK_VIEW_FETCHER))
            }.fetchPage(pageNo - 1, pageSize)
            PageResult(page.rows.map { it.toView() }, page.totalRowCount)
        }

    suspend fun history(id: Long, pageNo: Int, pageSize: Int): PageResult<MaintenanceTaskView> =
        withContext(Dispatchers.IO) {
            validatePage(pageNo, pageSize)
            val current = requireTask(id)
            val planId = current.maintenancePlan?.id ?: return@withContext PageResult(emptyList(), 0)
            val page = sqlClient.createQuery(IotMaintenanceTask::class) {
                contextProvider.current.visitTenantId?.let { where(table.tenantId eq it) }
                where(table.maintenancePlanId eq planId, table.id ne id)
                // 历史包括此前任务的真实状态，创建的新任务不会混进当前任务的历史。
                where(or(table.createTime lt current.createTime,
                    and(table.createTime eq current.createTime, table.id lt id)))
                orderBy(table.createTime.desc(), table.id.desc())
                select(table.fetch(TASK_VIEW_FETCHER))
            }.fetchPage(pageNo - 1, pageSize)
            PageResult(page.rows.map { it.toView() }, page.totalRowCount)
        }

    private fun requireTask(id: Long): IotMaintenanceTask = sqlClient.createQuery(IotMaintenanceTask::class) {
        where(table.id eq id)
        contextProvider.current.visitTenantId?.let { where(table.tenantId eq it) }
        select(table.fetch(TASK_VIEW_FETCHER))
    }.execute().firstOrNull() ?: throw BusinessException(IOT_MAINTENANCE_TASK_NOT_EXISTS, "保养任务不存在或无权访问")
}

private fun validatePage(pageNo: Int, pageSize: Int) {
    if (pageNo < 1 || pageSize !in 1..100 || (pageNo.toLong() - 1) * pageSize > Int.MAX_VALUE) throw ValidationException("页码必须大于 0，每页条数必须为 1 至 100")
}

internal fun IotMaintenanceTask.toView(): MaintenanceTaskView {
    val plan = maintenancePlan
    val asset = device ?: plan?.device
    val person = completedBy ?: startedBy
    val personName = person?.let { it.realname?.takeIf(String::isNotBlank)
        ?: it.nickname?.takeIf(String::isNotBlank) ?: it.username }
    return MaintenanceTaskView(
        id = id.toString(), maintenancePlanId = plan?.id?.toString(), orderNo = orderNo,
        planName = plan?.let { listOfNotNull(it.device?.name, it.maintenanceType?.takeIf(String::isNotBlank)).joinToString(" · ") },
        deviceName = asset?.name, deviceLocation = asset?.address,
        createTime = createTime, plannedTime = plannedTime, overdueTime = overdueTime, completeTime = completeTime,
        handlerName = personName ?: handlerName, handlerMobile = person?.mobile ?: handlerMobile,
        workOrderStatus = workOrderStatus?.code, statusName = workOrderStatus?.description,
        maintenanceResult = maintenanceResult ?: handleContent?.joinToString("；"),
        images = images.orEmpty(), itemChecklist = itemChecklist, tools = tools, standard = standard,
        notice = notice, version = version,
    )
}

private val TASK_VIEW_FETCHER = newFetcher(IotMaintenanceTask::class).by {
    allScalarFields()
    device { name(); address() }
    maintenancePlan { maintenanceType(); device { name(); address() } }
    startedBy { realname(); nickname(); username(); mobile() }
    completedBy { realname(); nickname(); username(); mobile() }
}

/** 与生成服务一致的“保养任务不存在”业务错误码。 */
private const val IOT_MAINTENANCE_TASK_NOT_EXISTS = 1_052_015_001
