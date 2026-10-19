package site.addzero.biz.iot.inspection.task.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.inspection.plan.generated.entity.*
import site.addzero.biz.iot.inspection.point.generated.entity.*
import site.addzero.biz.iot.inspection.route.generated.entity.*
import site.addzero.biz.iot.inspection.task.generated.entity.*
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import java.time.LocalDateTime

/** 详情仅返回展示字段，字符串编号避免前端丢失 Long 精度。 */
data class PatrolTaskView(
    val id: String,
    val orderNo: String?,
    val planName: String?,
    val routeName: String?,
    val createTime: LocalDateTime,
    val planTime: LocalDateTime?,
    val deadlineTime: LocalDateTime?,
    val handleTime: LocalDateTime?,
    val handlerName: String?,
    val handlerMobile: String?,
    val statusName: String?,
    val workOrderStatus: String?,
    val handleContent: String?,
    val points: List<PatrolTaskPointView>,
)

data class PatrolTaskPointView(val id: String, val pointName: String, val pointNo: String?, val locationName: String)

/** 在当前租户内读取任务及关联点位，不加载用户凭据和资产配置。 */
@Single
class PatrolTaskViews(private val sqlClient: KSqlClient, private val contextProvider: CallContextProvider) {
    suspend fun detail(id: Long): PatrolTaskView = withContext(Dispatchers.IO) {
        val task = sqlClient.createQuery(IotPatrolTask::class) {
            where(table.id eq id)
            contextProvider.current.visitTenantId?.let { where(table.tenantId eq it) }
            select(table.fetch(PATROL_TASK_DETAIL_FETCHER))
        }.execute().firstOrNull()
            ?: throw BusinessException(1_052_013_000, "巡检任务不存在或无权访问")
        task.toDetailView()
    }
}

internal fun IotPatrolTask.toDetailView(): PatrolTaskView = PatrolTaskView(
    id = id.toString(),
    orderNo = orderNo,
    planName = patrolPlan?.planName,
    routeName = patrolRoute?.routeName,
    createTime = createTime,
    planTime = planTime,
    deadlineTime = deadlineTime,
    handleTime = handleTime,
    handlerName = handlerName,
    handlerMobile = handlerMobile,
    statusName = workOrderStatus?.description,
    workOrderStatus = workOrderStatus?.code,
    handleContent = handleContent,
    // 只展示本次任务关联的点位，不能用可能已经变更的路线覆盖任务数据。
    points = patrolPoints.map { PatrolTaskPointView(it.id.toString(), it.pointName, it.pointNo, it.locationName) },
)

private val PATROL_TASK_DETAIL_FETCHER = newFetcher(IotPatrolTask::class).by {
    orderNo()
    createTime()
    planTime()
    deadlineTime()
    handleTime()
    handlerName()
    handlerMobile()
    workOrderStatus()
    handleContent()
    patrolPlan { planName() }
    patrolRoute { routeName() }
    patrolPoints { pointName(); pointNo(); locationName() }
}
