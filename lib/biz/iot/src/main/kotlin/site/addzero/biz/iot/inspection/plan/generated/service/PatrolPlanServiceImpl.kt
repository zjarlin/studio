package site.addzero.biz.iot.inspection.plan.generated.service
import site.addzero.iot.driver.*

import site.addzero.biz.iot.inspection.plan.generated.entity.*
import site.addzero.biz.iot.inspection.point.generated.entity.*
import site.addzero.biz.iot.inspection.route.generated.entity.*
import site.addzero.biz.iot.inspection.task.generated.entity.*
import org.babyfish.jimmer.sql.ast.mutation.AssociatedSaveMode
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.inspection.task.service.impl.PatrolTaskMutationHook
import site.addzero.biz.iot.inspection.plan.generated.service.IotPatrolPlanApplicationService
import site.addzero.biz.iot.project.generated.entity.IotProject
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.persistence.Transaction
import java.time.LocalDate
import java.time.LocalDateTime

/** 根据巡检计划生成巡检任务。 */
@Single
class PatrolPlanServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val taskMutationHook: PatrolTaskMutationHook,
    private val callContextProvider: CallContextProvider,
) : IotPatrolPlanApplicationService {
    private val context
        get() = callContextProvider.current

    override suspend fun generateTask(id: Long): Long = transaction {
        val plan = findPlanRequired(id)
        val route = plan.route
            ?: throw BusinessException(IOT_PATROL_ROUTE_NOT_EXISTS, "IoT 巡检路线不存在")
        if (context.visitTenantId != null && route.tenantId != context.visitTenantId) {
            throw BusinessException(IOT_PATROL_ROUTE_NOT_EXISTS, "IoT 巡检路线不存在")
        }
        val points = route.routePoints
        if (points.isEmpty()) {
            throw BusinessException(IOT_PATROL_ROUTE_POINT_EMPTY, "IoT 巡检路线未配置巡检点")
        }
        if (context.visitTenantId != null && points.any { point -> point.tenantId != context.visitTenantId }) {
            throw BusinessException(IOT_PATROL_POINT_NOT_EXISTS, "IoT 巡检点不存在")
        }
        val task = IotPatrolTask {
            title = plan.planName
            description = plan.remark.orEmpty()
            tenantId = context.visitTenantId
            creatorId = context.userId
            updaterId = context.userId
            project = plan.project?.let { project -> IotProject { this.id = project.id } }
            device = plan.device?.let { device -> IotDevice { this.id = device.id } }
            planTime = plan.resolvePlanTime()
            deadlineTime = plan.resolveDeadlineTime()
            handlerId = plan.handlerId
            handlerName = plan.handlerName
            handlerMobile = plan.handlerMobile
            patrolRoute = IotPatrolRoute { this.id = route.id }
            patrolPlan = IotPatrolPlan { this.id = plan.id }
            patrolPoints = points.map { point -> IotPatrolPoint { this.id = point.id } }
            locationName = points.first().locationName
        }
        val preparedTask = taskMutationHook.prepareCreate(task)
        val saved = sqlClient.save(preparedTask) {
            setMode(SaveMode.INSERT_ONLY)
            setAssociatedModeAll(AssociatedSaveMode.REPLACE)
        }.modifiedEntity
        sqlClient.save(
            IotPatrolPlan {
                this.id = plan.id
                lastGenerateTime = LocalDateTime.now()
                updaterId = context.userId
            },
        ) {
            setMode(SaveMode.UPDATE_ONLY)
        }
        saved.id
    }

    private fun findPlanRequired(id: Long): IotPatrolPlan =
        sqlClient.createQuery(IotPatrolPlan::class) {
            where(table.id eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(PATROL_PLAN_TASK_FETCHER))
        }.execute().firstOrNull()
            ?: throw BusinessException(IOT_PATROL_PLAN_NOT_EXISTS, "IoT 巡检计划不存在")
}

private fun IotPatrolPlan.resolvePlanTime(): LocalDateTime {
    planTime?.let { return it }
    val date = startDate ?: LocalDate.now()
    return startTime?.let(date::atTime) ?: date.atStartOfDay()
}

private fun IotPatrolPlan.resolveDeadlineTime(): LocalDateTime {
    deadlineTime?.let { return it }
    val date = endDate ?: startDate ?: LocalDate.now()
    return endTime?.let(date::atTime) ?: date.atTime(23, 59, 59)
}

private const val IOT_PATROL_PLAN_NOT_EXISTS = 1_052_010_000
private const val IOT_PATROL_ROUTE_NOT_EXISTS = 1_052_011_000
private const val IOT_PATROL_ROUTE_POINT_EMPTY = 1_052_011_001
private const val IOT_PATROL_POINT_NOT_EXISTS = 1_052_012_000
private val PATROL_PLAN_TASK_FETCHER: Fetcher<IotPatrolPlan> = newFetcher(IotPatrolPlan::class).by {
    allScalarFields()
    project { allScalarFields() }
    device { allScalarFields() }
    route {
        allScalarFields()
        routePoints { allScalarFields() }
    }
}
