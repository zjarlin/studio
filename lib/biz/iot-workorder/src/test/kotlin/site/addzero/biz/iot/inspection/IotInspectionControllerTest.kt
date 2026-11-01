package site.addzero.biz.iot.inspection
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeModelContract
import site.addzero.biz.iot.TestIotPatrolPlanCrudService
import site.addzero.biz.iot.TestIotPatrolTaskCrudService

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
import site.addzero.biz.iot.inspection.plan.generated.controller.IotPatrolPlanController
import site.addzero.biz.iot.inspection.route.generated.controller.IotPatrolRouteController
import site.addzero.biz.iot.inspection.task.generated.controller.IotPatrolTaskController
import site.addzero.biz.iot.inspection.plan.generated.entity.*
import site.addzero.biz.iot.inspection.point.generated.entity.*
import site.addzero.biz.iot.inspection.route.generated.entity.*
import site.addzero.biz.iot.inspection.task.generated.entity.*
import site.addzero.biz.iot.inspection.plan.generated.service.IotPatrolPlanApplicationService
import site.addzero.biz.iot.inspection.task.generated.service.IotPatrolTaskApplicationService
import site.addzero.biz.iot.inspection.route.generated.service.IotPatrolRouteService as GeneratedIotPatrolRouteService
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.excel.model.CrudExcelColumn
import site.addzero.platform.crud.excel.model.CrudExcelFile
import site.addzero.platform.crud.excel.service.CrudExcelOperations
import site.addzero.platform.crud.excel.model.CrudExcelSpec
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.time.LocalDateTime

class IotInspectionControllerTest {
    @Test
    fun `routes ordinary patrol writes through generated CRUD exactly once`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val generatedService = RecordingGeneratedPatrolRouteService()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = INSPECTION_PERMISSIONS,
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    IotPatrolRouteController(generatedService).install(this)
                }
            }
        }

        val responses = listOf(
            client.postJson("/iot/patrol-route/create", token, ROUTE_BODY),
            client.postJson("/iot/patrol-route/upsert", token, ROUTE_BODY),
            client.get("/iot/patrol-route/page?pageNo=1&pageSize=10") { bearerAuth(token) },
            client.putJson("/iot/patrol-route/update", token, ROUTE_BODY),
            client.delete("/iot/patrol-route/delete?id=12") { bearerAuth(token) },
        )

        val mapper = jacksonObjectMapper()
        responses.forEach { response ->
            assertEquals(HttpStatusCode.OK, response.status)
            assertEquals(0, mapper.readTree(response.body<String>())["code"].asInt())
        }
        assertEquals(1, generatedService.createCalls)
        assertEquals(1, generatedService.upsertCalls)
        assertEquals(1, generatedService.pageCalls)
        assertEquals(1, generatedService.updateCalls)
        assertEquals(1, generatedService.deleteCalls)
    }

    @Test
    fun `serves inspection custom routes with JWT context`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val services = RecordingInspectionServices(callContextProvider)
        val planCrudService = TestIotPatrolPlanCrudService()
        val taskCrudService = TestIotPatrolTaskCrudService()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = INSPECTION_PERMISSIONS,
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    IotPatrolPlanController(planCrudService, services).install(this)
                    IotPatrolTaskController(taskCrudService, services,
                        site.addzero.biz.iot.inspection.task.service.PatrolTaskViews(
                            org.babyfish.jimmer.sql.kt.newKSqlClient { }, callContextProvider)).install(this)
                }
            }
        }

        val responses = listOf(
            client.post("/iot/patrol-plan/generate-task?id=14") { bearerAuth(token) },
            client.get(
                "/iot/patrol-task/statistics?projectId=2&deviceId=3&" +
                    "createTime[]=2026-07-01%2000:00:00&createTime[]=2026-07-30%2023:59:59",
            ) { bearerAuth(token) },
            client.put("/iot/patrol-task/start?id=16") { bearerAuth(token) },
            client.putJson("/iot/patrol-task/complete", token, """{"id":"16","handleContent":"完成"}"""),
        )

        responses.forEach { response -> assertEquals(HttpStatusCode.OK, response.status) }
        val mapper = jacksonObjectMapper()
        responses.forEach { response -> assertEquals(0, mapper.readTree(response.body<String>())["code"].asInt()) }
        assertEquals(14L, services.planId)
        assertEquals(16L, services.taskId)
        assertEquals(2L, services.statisticsProjectId)
        assertEquals(3L, services.statisticsDeviceId)
        assertTrue(services.contexts.isNotEmpty())
        assertTrue(services.contexts.all { context -> context.userId == 7L && context.visitTenantId == 9L })
    }
}

private class RecordingInspectionServices(
    private val callContextProvider: RequestCallContextProvider,
) :
    IotPatrolPlanApplicationService,
    IotPatrolTaskApplicationService {
    val contexts = mutableListOf<CallContext>()
    var planId: Long? = null
    var taskId: Long? = null
    var statisticsProjectId: Long? = null
    var statisticsDeviceId: Long? = null
    override suspend fun generateTask(id: Long): Long {
        planId = id
        contexts += callContextProvider.current
        return 15
    }

    override suspend fun statistics(
        projectId: Long?,
        deviceId: Long?,
        createTimeStart: LocalDateTime?,
        createTimeEnd: LocalDateTime?,
    ): Map<String, Long> {
        statisticsProjectId = projectId
        statisticsDeviceId = deviceId
        contexts += callContextProvider.current
        return linkedMapOf(
            "total" to 1,
            "PENDING" to 1,
            "PROCESSING" to 0,
            "COMPLETED" to 0,
            "OVERDUE" to 0,
            "CANCELLED" to 0,
        )
    }

    override suspend fun start(id: Long): Boolean {
        taskId = id
        contexts += callContextProvider.current
        return true
    }

    override suspend fun complete(task: IotPatrolTask): Boolean {
        taskId = task.id
        contexts += callContextProvider.current
        return true
    }
}

private class RecordingGeneratedPatrolRouteService :
    GeneratedIotPatrolRouteService,
    CrudExcelOperations by RecordingPatrolRouteExcelOperations {
    override val entityClass = IotPatrolRoute::class
    override val contract = runtimeModelContract("iotPatrolRoute")
    var createCalls = 0
    var upsertCalls = 0
    var pageCalls = 0
    var updateCalls = 0
    var deleteCalls = 0

    override suspend fun create(entity: IotPatrolRoute): IotPatrolRoute {
        createCalls += 1
        return entity
    }

    override suspend fun upsert(entity: IotPatrolRoute): IotPatrolRoute {
        upsertCalls += 1
        return entity
    }

    override suspend fun update(entity: IotPatrolRoute): Int {
        updateCalls += 1
        return 1
    }

    override suspend fun delete(id: Long): Boolean {
        deleteCalls += 1
        return true
    }

    override suspend fun deleteList(ids: List<Long>): Boolean = true

    override suspend fun findById(id: Long): IotPatrolRoute? = null

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<IotPatrolRoute> {
        pageCalls += 1
        return PageResult(emptyList(), 0)
    }

    override suspend fun simpleList(
        conditions: Map<String, List<String>>,
    ): List<IotPatrolRoute> = emptyList()

    override suspend fun listByCondition(
        condition: IotPatrolRoute?,
    ): List<IotPatrolRoute> = emptyList()
}

private object RecordingPatrolRouteExcelOperations : CrudExcelOperations {
    private val routeNameColumn = CrudExcelColumn("routeName", "路线名称", true, "string")

    override val spec = CrudExcelSpec(
        importEnabled = true,
        exportEnabled = true,
        fileName = "patrol-routes.xlsx",
        templateFileName = "patrol-routes-template.xlsx",
        sheetName = "routes",
        importColumns = listOf(routeNameColumn),
        exportColumns = listOf(routeNameColumn),
    )

    override suspend fun importTemplate(): CrudExcelFile =
        CrudExcelFile(spec.templateFileName, byteArrayOf())

    override suspend fun export(
        conditions: Map<String, List<String>>,
    ): CrudExcelFile = CrudExcelFile(spec.fileName, byteArrayOf())

    override suspend fun import(
        bytes: ByteArray,
        updateSupport: Boolean,
    ): Int = 0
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

private val INSPECTION_PERMISSIONS = setOf(
    "GET:/iot/patrol-route/**",
    "POST:/iot/patrol-route/**",
    "PUT:/iot/patrol-route/**",
    "DELETE:/iot/patrol-route/**",
    "POST:/iot/patrol-plan/**",
    "GET:/iot/patrol-task/**",
    "PUT:/iot/patrol-task/**",
)
private const val ROUTE_BODY = """{"routeName":"日常路线","status":0,"routePointIds":[]}"""
