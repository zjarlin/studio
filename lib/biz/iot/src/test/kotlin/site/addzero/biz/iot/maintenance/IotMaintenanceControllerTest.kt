package site.addzero.biz.iot.maintenance
import site.addzero.iot.driver.*

import site.addzero.biz.iot.TestIotMaintenancePlanCrudService
import site.addzero.biz.iot.TestIotMaintenanceTaskCrudService
import site.addzero.biz.iot.maintenance.generated.controller.IotMaintenancePlanController
import site.addzero.biz.iot.maintenance.task.generated.controller.IotMaintenanceTaskController
import site.addzero.biz.iot.maintenance.task.generated.dto.IotMaintenanceTaskCompleteInput
import site.addzero.biz.iot.maintenance.task.generated.dto.IotMaintenanceTaskPageInput
import site.addzero.biz.iot.maintenance.generated.service.IotMaintenanceService


import site.addzero.biz.iot.maintenance.generated.entity.*
import site.addzero.biz.iot.maintenance.task.generated.entity.*
import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.PageResult
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary

class IotMaintenanceControllerTest {
    @Test
    fun `serves maintenance custom routes with JWT context`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingMaintenanceService(callContextProvider)
        val planCrudService = TestIotMaintenancePlanCrudService()
        val taskCrudService = TestIotMaintenanceTaskCrudService()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = MAINTENANCE_PERMISSIONS,
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    IotMaintenancePlanController(planCrudService, service).install(this)
                    IotMaintenanceTaskController(taskCrudService, service,
                        site.addzero.biz.iot.maintenance.task.service.MaintenanceTaskViews(
                            org.babyfish.jimmer.sql.kt.newKSqlClient { }, callContextProvider),
                    ).install(this)
                }
            }
        }

        val responses = listOf(
            client.get("/iot/maintenance-plan/page?pageNo=4&pageSize=7") { bearerAuth(token) },
            client.postJson("/iot/maintenance-plan/create", token, PLAN_BODY),
            client.post("/iot/maintenance-plan/generate-due-tasks") { bearerAuth(token) },
            client.put("/iot/maintenance-plan/update-status?id=11&status=1") { bearerAuth(token) },
            client.delete("/iot/maintenance-plan/delete?id=11") { bearerAuth(token) },
            client.delete("/iot/maintenance-plan/delete-list?ids=11&ids=12&ids=13") { bearerAuth(token) },
            client.postJson("/iot/maintenance-task/create", token, TASK_BODY),
            client.postJson("/iot/maintenance-task/upsert", token, TASK_BODY),
            client.get(
                "/iot/maintenance-task/page?keyword=泵房&taskStatus=3&maintenancePlanId=11&pageNo=2&pageSize=5",
            ) { bearerAuth(token) },
            client.get("/iot/maintenance-task/my-history?keyword=泵房&pageNo=3&pageSize=6") {
                bearerAuth(token)
            },
            client.put("/iot/maintenance-task/start?id=21&version=4") { bearerAuth(token) },
            client.putJson("/iot/maintenance-task/mark-completed", token, COMPLETE_BODY),
        )

        responses.forEach { response -> assertEquals(HttpStatusCode.OK, response.status) }
        val mapper = jacksonObjectMapper()
        responses.forEach { response -> assertEquals(0, mapper.readTree(response.body<String>())["code"].asInt()) }
        assertEquals(11L, service.planId)
        assertEquals(1, planCrudService.pageCalls)
        assertEquals(4, planCrudService.pageNo)
        assertEquals(7, planCrudService.pageSize)
        assertEquals(listOf(11L, 12L, 13L), service.planIds)
        assertEquals(1, service.planStatus)
        assertEquals(21L, service.taskId)
        assertEquals(4, service.taskVersion)
        assertEquals(IotWorkOrderStatus.OVERDUE, service.pageQuery?.taskStatus)
        assertEquals(11L, service.pageQuery?.maintenancePlanId)
        assertEquals(2, service.pageQuery?.pageNo)
        assertEquals(5, service.pageQuery?.pageSize)
        assertEquals(3, service.historyQuery?.pageNo)
        assertEquals(6, service.historyQuery?.pageSize)
        assertEquals("保养完成", service.completeCommand?.maintenanceResult)
        assertTrue(service.contexts.isNotEmpty())
        assertTrue(service.contexts.all { context -> context.userId == 7L && context.visitTenantId == 9L })
    }
}

private class RecordingMaintenanceService(
    private val callContextProvider: RequestCallContextProvider,
) : IotMaintenanceService {
    val contexts = mutableListOf<CallContext>()
    var planId: Long? = null
    var planIds: List<Long>? = null
    var planStatus: Int? = null
    var taskId: Long? = null
    var taskVersion: Int? = null
    var pageQuery: IotMaintenanceTaskPageInput? = null
    var historyQuery: IotMaintenanceTaskPageInput? = null
    var completeCommand: IotMaintenanceTaskCompleteInput? = null

    override suspend fun createPlan(plan: IotMaintenancePlan): IotMaintenancePlan = plan.record()

    override suspend fun deletePlan(id: Long): Boolean {
        planId = id
        contexts += callContextProvider.current
        return true
    }

    override suspend fun deletePlans(ids: List<Long>): Boolean {
        planIds = ids
        contexts += callContextProvider.current
        return true
    }

    override suspend fun updatePlanStatus(id: Long, status: Int): Boolean {
        planId = id
        planStatus = status
        contexts += callContextProvider.current
        return true
    }

    override suspend fun generateDueTasks(): Int {
        contexts += callContextProvider.current
        return 2
    }

    override suspend fun markOverdueTasks(): Int {
        contexts += callContextProvider.current
        return 2
    }

    override suspend fun createTask(task: IotMaintenanceTask): IotMaintenanceTask = task.record()

    override suspend fun upsertTask(task: IotMaintenanceTask): IotMaintenanceTask = task.record()

    override suspend fun findTaskPage(
        query: IotMaintenanceTaskPageInput,
    ): PageResult<IotMaintenanceTask> {
        pageQuery = query
        contexts += callContextProvider.current
        return PageResult(emptyList(), 0)
    }

    override suspend fun findMyHistory(
        query: IotMaintenanceTaskPageInput,
    ): PageResult<IotMaintenanceTask> {
        historyQuery = query
        contexts += callContextProvider.current
        return PageResult(emptyList(), 0)
    }

    override suspend fun startTask(id: Long, version: Int): Boolean {
        taskId = id
        taskVersion = version
        contexts += callContextProvider.current
        return true
    }

    override suspend fun completeTask(
        command: IotMaintenanceTaskCompleteInput,
    ): Boolean {
        completeCommand = command
        taskId = command.maintenanceTaskId
        taskVersion = command.version
        contexts += callContextProvider.current
        return true
    }

    private fun <T> T.record(): T {
        contexts += callContextProvider.current
        return this
    }
}

private suspend fun io.ktor.client.HttpClient.postJson(url: String, token: String, body: String) = post(url) {
    bearerAuth(token)
    contentType(ContentType.Application.Json)
    setBody(body)
}

private suspend fun io.ktor.client.HttpClient.putJson(url: String, token: String, body: String) = put(url) {
    bearerAuth(token)
    contentType(ContentType.Application.Json)
    setBody(body)
}

private val MAINTENANCE_PERMISSIONS = setOf(
    "GET:/iot/maintenance-plan/**",
    "POST:/iot/maintenance-plan/**",
    "PUT:/iot/maintenance-plan/**",
    "DELETE:/iot/maintenance-plan/**",
    "GET:/iot/maintenance-task/**",
    "POST:/iot/maintenance-task/**",
    "PUT:/iot/maintenance-task/**",
)
private const val PLAN_BODY = """{"deviceId":"2","maintenanceType":"regular","periodDays":30,"handlerName":"张三","handlerMobile":"13800000000","itemChecklist":["润滑"],"tools":"扳手","standard":"无异响","notice":"停机操作","status":1}"""
private const val TASK_BODY = """{"maintenancePlanId":"11","handlerName":"张三","handlerMobile":"13800000000","plannedTime":"2026-07-30 10:00:00","overdueTime":"2026-08-29 10:00:00","itemChecklist":["润滑"],"tools":"扳手","standard":"无异响","notice":"停机操作"}"""
private const val COMPLETE_BODY = """{"maintenanceTaskId":"21","version":4,"maintenanceResult":"保养完成","handleContent":["润滑"],"images":[],"videos":[]}"""
