package site.addzero.biz.iot.maintenance
import site.addzero.iot.driver.*

import site.addzero.biz.iot.maintenance.task.generated.dto.IotMaintenanceTaskCompleteInput
import site.addzero.biz.iot.maintenance.task.generated.dto.IotMaintenanceTaskPageInput
import site.addzero.biz.iot.maintenance.generated.service.IotMaintenanceService
import site.addzero.biz.iot.maintenance.job.GenerateDueMaintenanceTasksJob
import site.addzero.biz.iot.maintenance.job.MarkOverdueMaintenanceTasksJob


import site.addzero.biz.iot.maintenance.generated.entity.*
import site.addzero.biz.iot.maintenance.task.generated.entity.*
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.PageResult
import site.addzero.platform.web.RequestCallContextProvider

class IotMaintenanceScheduledJobsTest {
    @Test
    fun `周期任务使用无租户系统上下文调用保养服务`() = runBlocking {
        val service = ScheduledJobMaintenanceService(RequestCallContextProvider())

        GenerateDueMaintenanceTasksJob(service).execute()
        MarkOverdueMaintenanceTasksJob(service).execute()

        assertEquals("0 * * * * 480o", GenerateDueMaintenanceTasksJob(service).schedule)
        assertEquals("0 0 * * * 480o", MarkOverdueMaintenanceTasksJob(service).schedule)
        assertEquals(2, service.contexts.size)
        service.contexts.forEach { context ->
            assertNull(context.principal)
            assertNull(context.visitTenantId)
        }
        assertEquals(1, service.generateCount)
        assertEquals(1, service.markOverdueCount)
    }
}

private class ScheduledJobMaintenanceService(
    private val callContextProvider: RequestCallContextProvider,
) : IotMaintenanceService {
    val contexts = mutableListOf<CallContext>()
    var generateCount = 0
    var markOverdueCount = 0

    override suspend fun generateDueTasks(): Int {
        contexts += callContextProvider.current
        generateCount++
        return 0
    }

    override suspend fun markOverdueTasks(): Int {
        contexts += callContextProvider.current
        markOverdueCount++
        return 0
    }

    override suspend fun createPlan(
        plan: IotMaintenancePlan,
    ): IotMaintenancePlan = unsupported()

    override suspend fun deletePlan(id: Long) = unsupported<Boolean>()

    override suspend fun deletePlans(ids: List<Long>) = unsupported<Boolean>()

    override suspend fun updatePlanStatus(id: Long, status: Int) = unsupported<Boolean>()

    override suspend fun createTask(task: IotMaintenanceTask) = unsupported<IotMaintenanceTask>()

    override suspend fun upsertTask(task: IotMaintenanceTask) = unsupported<IotMaintenanceTask>()

    override suspend fun findTaskPage(
        query: IotMaintenanceTaskPageInput,
    ): PageResult<IotMaintenanceTask> = unsupported()

    override suspend fun findMyHistory(
        query: IotMaintenanceTaskPageInput,
    ): PageResult<IotMaintenanceTask> = unsupported()

    override suspend fun startTask(id: Long, version: Int) = unsupported<Boolean>()

    override suspend fun completeTask(
        command: IotMaintenanceTaskCompleteInput,
    ) = unsupported<Boolean>()
}

private fun <T> unsupported(): T = error("测试未调用")
