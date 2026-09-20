package site.addzero.biz.iot.repair
import site.addzero.iot.driver.*

import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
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
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.repair.generated.controller.IotMalfunctionApplicationController
import site.addzero.biz.iot.repair.generated.entity.IotMalfunction
import site.addzero.biz.iot.repair.generated.service.FindMalfunctionPageResponse
import site.addzero.biz.iot.repair.generated.service.IotMalfunctionApplicationService
import site.addzero.biz.iot.repair.task.generated.controller.IotRepairTaskApplicationController
import site.addzero.biz.iot.repair.task.generated.entity.IotRepairTask
import site.addzero.biz.iot.repair.task.generated.service.FindMyHistoryResponse
import site.addzero.biz.iot.repair.task.generated.service.FindTaskPageResponse
import site.addzero.biz.iot.repair.task.generated.service.IotRepairTaskApplicationService
import site.addzero.biz.iot.runtimeApiContract
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.lowcode.LowcodeContractResolver
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.generator.LowcodeOperationImplementation
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.starter.openapi.installOpenApiController
import tools.jackson.module.kotlin.jacksonObjectMapper

class IotRepairControllerTest {
    @Test
    fun `metadata owns all repair routes`() {
        val malfunctionContract = runtimeApiContract(MALFUNCTION_CONTRACT_CODE)
        val taskContract = runtimeApiContract(TASK_CONTRACT_CODE)
        val operations = malfunctionContract.customOperations + taskContract.customOperations

        assertEquals("IoT 故障上报应用服务", malfunctionContract.modelName)
        assertEquals("IoT 维修任务应用服务", taskContract.modelName)
        assertEquals("/iot-malfunction", malfunctionContract.path)
        assertEquals("/iot-repair-task", taskContract.path)
        assertEquals(EXPECTED_ROUTES, operations.map { operation -> operation.method.name to operation.path }.toSet())
        assertEquals(EXPECTED_SUMMARIES, operations.map { operation -> operation.name }.toSet())
        assertTrue(operations.all { operation -> operation.implementation == LowcodeOperationImplementation.GENERATED })
        assertTrue(operations.all { operation -> operation.authenticated && operation.callContext })
        assertEquals("iotMalfunction", malfunctionContract.customOperations.first().requestBody?.schema?.typeRef?.modelCode)
        assertEquals("", malfunctionContract.customOperations.first().requestBody?.schema?.typeRef?.dtoCode)
        val malfunctionSchema = malfunctionContract.dtoSchemas.single { schema ->
            schema.ref.modelCode == "iotMalfunction"
        }
        val deviceSchema = malfunctionSchema.properties.getValue("device")
        assertEquals("IoT 故障上报", malfunctionSchema.description)
        assertEquals("故障描述。", malfunctionSchema.properties.getValue("faultDescription").description)
        assertEquals("object", deviceSchema.type)
        assertTrue("id" in deviceSchema.properties)
        assertTrue("name" in deviceSchema.properties)
        assertTrue("deviceId" in malfunctionSchema.properties)
        assertEquals("iotRepairTask", taskContract.customOperations.first().requestBody?.schema?.typeRef?.modelCode)
        assertEquals("", taskContract.customOperations.first().requestBody?.schema?.typeRef?.dtoCode)
        assertEquals(setOf("list", "total"), responseProperties(malfunctionContract, "findMalfunctionPage"))
        assertEquals(setOf("list", "total"), responseProperties(taskContract, "findTaskPage"))
        assertEquals(setOf("list", "total"), responseProperties(taskContract, "findMyHistory"))
        assertEquals("0", IotWorkOrderStatus.PENDING.code)
        assertEquals("1", IotWorkOrderStatus.PROCESSING.code)
        assertEquals("2", IotWorkOrderStatus.COMPLETED.code)
        assertEquals("4", IotWorkOrderStatus.CANCELLED.code)
    }

    @Test
    fun `generated openapi preserves repair paths summaries and groups`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installOpenApiController(
                    lowcodeContracts = listOf(
                        runtimeApiContract(MALFUNCTION_CONTRACT_CODE),
                        runtimeApiContract(TASK_CONTRACT_CODE),
                    ),
                )
            }
        }

        val response = client.get("/v3/api-docs")
        val document = jacksonObjectMapper().readTree(response.body<String>())
        val createOperation = document["paths"]["/iot-malfunction/create"]["post"]
        val malfunctionSchema = document["components"]["schemas"]["iotMalfunction_entity"]
        val summaries = linkedSetOf<String>()
        EXPECTED_ROUTES.forEach { (method, path) ->
            val operation = document["paths"][path][method.lowercase()]
            val group = if (path.startsWith("/iot-malfunction/")) {
                "故障上报、查询和状态流转"
            } else {
                "维修任务查询、处理记录和状态流转"
            }
            summaries += operation["summary"].asString()
            assertEquals(listOf(group), operation["tags"].values().asSequence().map { tag -> tag.asString() }.toList())
        }

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(
            "#/components/schemas/iotMalfunction_entity",
            createOperation["requestBody"]["content"]["application/json"]["schema"]["\$ref"].asString(),
        )
        assertEquals("IoT 故障上报", malfunctionSchema["description"].asString())
        assertEquals("故障描述。", malfunctionSchema["properties"]["faultDescription"]["description"].asString())
        assertEquals(EXPECTED_SUMMARIES, summaries)
    }

    @Test
    fun `generated controllers preserve all repair requests and JWT context`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val malfunctionService = RecordingMalfunctionService(callContextProvider)
        val taskService = RecordingTaskService(callContextProvider)
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(7, 1, 9, REPAIR_PERMISSIONS, emptySet()),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    IotMalfunctionApplicationController(malfunctionService, REPAIR_CONTRACT_RESOLVER).install(this)
                    IotRepairTaskApplicationController(taskService, REPAIR_CONTRACT_RESOLVER).install(this)
                }
            }
        }

        val responses = listOf(
            client.postJson("/iot-malfunction/create", token, MALFUNCTION_BODY),
            client.get("/iot-malfunction/get?id=11") { bearerAuth(token) },
            client.get("/iot-malfunction/page?keyword=泵房&pageNo=2&pageSize=5") { bearerAuth(token) },
            client.put("/iot-malfunction/mark-pending?id=11") { bearerAuth(token) },
            client.put("/iot-malfunction/mark-processing?id=11") { bearerAuth(token) },
            client.put("/iot-malfunction/mark-processed?id=11") { bearerAuth(token) },
            client.put("/iot-malfunction/mark-cancelled?id=11") { bearerAuth(token) },
            client.postJson("/iot-repair-task/create", token, "{}"),
            client.get("/iot-repair-task/get?id=21") { bearerAuth(token) },
            client.get("/iot-repair-task/page?keyword=泵房&taskStatus=1&malfunctionId=11&pageNo=2&pageSize=5") {
                bearerAuth(token)
            },
            client.get("/iot-repair-task/my-history?pageNo=3&pageSize=6") { bearerAuth(token) },
            client.put("/iot-repair-task/mark-pending?id=21&version=4&handleContent=退单") { bearerAuth(token) },
            client.put("/iot-repair-task/mark-processing?id=21&version=5") { bearerAuth(token) },
            client.put(
                "/iot-repair-task/mark-completed?id=21&version=6&handleContent=完成&handleFileIds=1,2&repairImages=[]",
            ) { bearerAuth(token) },
            client.put("/iot-repair-task/mark-cancelled?id=21&version=7") { bearerAuth(token) },
        )

        val mapper = jacksonObjectMapper()
        responses.forEach { response ->
            assertEquals(HttpStatusCode.OK, response.status)
            assertEquals(0, mapper.readTree(response.body<String>())["code"].asInt())
        }
        listOf(2, 9, 10).forEach { index ->
            val data = mapper.readTree(responses[index].body<String>())["data"]
            assertTrue(data["list"].isArray)
            assertEquals(0L, data["total"].asLong())
        }

        assertEquals(11L, malfunctionService.malfunctionId)
        assertEquals(31L, malfunctionService.deviceId)
        assertEquals(listOf("pending", "processing", "processed", "cancelled"), malfunctionService.statusCalls)
        assertEquals(PageQuery("泵房", null, null, 2, 5), malfunctionService.page)
        assertEquals(21L, taskService.taskId)
        assertEquals(PageQuery("泵房", 1, 11, 2, 5), taskService.page)
        assertEquals(PageQuery(null, null, null, 3, 6), taskService.historyPage)
        assertEquals(
            listOf(
                TaskCommand("pending", 21, 4, "退单"),
                TaskCommand("processing", 21, 5),
                TaskCommand("completed", 21, 6, "完成", "1,2", "[]"),
                TaskCommand("cancelled", 21, 7),
            ),
            taskService.commands,
        )
        assertNull(taskService.commands[0].handleFileIds)
        assertNull(taskService.commands[0].repairImages)
        assertEquals(15, malfunctionService.contexts.size + taskService.contexts.size)
        assertTrue(
            (malfunctionService.contexts + taskService.contexts).all { context ->
                context.userId == 7L && context.visitTenantId == 9L
            },
        )
    }
}

private fun responseProperties(contract: LowcodeRestContract, operationCode: String): Set<String> =
    contract.customOperations.single { operation -> operation.operationCode == operationCode }
        .responseBody?.schema?.properties?.keys.orEmpty()

private class RecordingMalfunctionService(
    private val callContextProvider: RequestCallContextProvider,
) : IotMalfunctionApplicationService {
    val contexts = mutableListOf<CallContext>()
    val statusCalls = mutableListOf<String>()
    var malfunctionId: Long? = null
    var deviceId: Long? = null
    var page: PageQuery? = null

    override suspend fun createMalfunction(request: IotMalfunction): IotMalfunction {
        deviceId = requireNotNull(request.device).id
        return request.record()
    }

    override suspend fun findMalfunction(id: Long): IotMalfunction? {
        malfunctionId = id
        captureContext()
        return null
    }

    override suspend fun findMalfunctionPage(
        keyword: String?,
        pageNo: Int?,
        pageSize: Int?,
    ): FindMalfunctionPageResponse {
        page = PageQuery(keyword, null, null, pageNo, pageSize)
        captureContext()
        return FindMalfunctionPageResponse(emptyList(), 0)
    }

    override suspend fun markMalfunctionPending(id: Long): Boolean = mark(id, "pending")

    override suspend fun markMalfunctionProcessing(id: Long): Boolean = mark(id, "processing")

    override suspend fun markMalfunctionProcessed(id: Long): Boolean = mark(id, "processed")

    override suspend fun markMalfunctionCancelled(id: Long): Boolean = mark(id, "cancelled")

    private fun mark(id: Long, status: String): Boolean {
        malfunctionId = id
        statusCalls += status
        captureContext()
        return true
    }

    private fun <T> T.record(): T {
        captureContext()
        return this
    }

    private fun captureContext() {
        contexts += callContextProvider.current
    }
}

private class RecordingTaskService(
    private val callContextProvider: RequestCallContextProvider,
) : IotRepairTaskApplicationService {
    val contexts = mutableListOf<CallContext>()
    val commands = mutableListOf<TaskCommand>()
    var taskId: Long? = null
    var page: PageQuery? = null
    var historyPage: PageQuery? = null

    override suspend fun createTask(request: IotRepairTask): IotRepairTask = request.record()

    override suspend fun findTask(id: Long): IotRepairTask? {
        taskId = id
        captureContext()
        return null
    }

    override suspend fun findTaskPage(
        keyword: String?,
        taskStatus: Int?,
        malfunctionId: Long?,
        pageNo: Int?,
        pageSize: Int?,
    ): FindTaskPageResponse {
        page = PageQuery(keyword, taskStatus, malfunctionId, pageNo, pageSize)
        captureContext()
        return FindTaskPageResponse(emptyList(), 0)
    }

    override suspend fun findMyHistory(
        keyword: String?,
        taskStatus: Int?,
        malfunctionId: Long?,
        pageNo: Int?,
        pageSize: Int?,
    ): FindMyHistoryResponse {
        historyPage = PageQuery(keyword, taskStatus, malfunctionId, pageNo, pageSize)
        captureContext()
        return FindMyHistoryResponse(emptyList(), 0)
    }

    override suspend fun markTaskPending(id: Long, version: Int, handleContent: String?): Boolean =
        mark(TaskCommand("pending", id, version, handleContent))

    override suspend fun markTaskProcessing(id: Long, version: Int, handleContent: String?): Boolean =
        mark(TaskCommand("processing", id, version, handleContent))

    override suspend fun markTaskCompleted(
        id: Long,
        version: Int,
        handleContent: String?,
        handleFileIds: String?,
        repairImages: String?,
    ): Boolean = mark(TaskCommand("completed", id, version, handleContent, handleFileIds, repairImages))

    override suspend fun markTaskCancelled(id: Long, version: Int, handleContent: String?): Boolean =
        mark(TaskCommand("cancelled", id, version, handleContent))

    private fun mark(command: TaskCommand): Boolean {
        commands += command
        taskId = command.id
        captureContext()
        return true
    }

    private fun <T> T.record(): T {
        captureContext()
        return this
    }

    private fun captureContext() {
        contexts += callContextProvider.current
    }
}

private data class PageQuery(
    val keyword: String?,
    val taskStatus: Int?,
    val malfunctionId: Long?,
    val pageNo: Int?,
    val pageSize: Int?,
)

private data class TaskCommand(
    val status: String,
    val id: Long,
    val version: Int,
    val handleContent: String? = null,
    val handleFileIds: String? = null,
    val repairImages: String? = null,
)

private suspend fun io.ktor.client.HttpClient.postJson(url: String, token: String, body: String) = post(url) {
    bearerAuth(token)
    contentType(ContentType.Application.Json)
    setBody(body)
}

private const val MALFUNCTION_CONTRACT_CODE = "iotMalfunctionApplication"
private const val TASK_CONTRACT_CODE = "iotRepairTaskApplication"
private val REPAIR_CONTRACT_RESOLVER = object : LowcodeContractResolver {
    override fun requireModel(modelCode: String): LowcodeRestContract = error("测试不解析实体契约: $modelCode")

    override fun requireContract(contractCode: String): LowcodeRestContract = runtimeApiContract(contractCode)
}
private val EXPECTED_ROUTES = setOf(
    "POST" to "/iot-malfunction/create",
    "GET" to "/iot-malfunction/get",
    "GET" to "/iot-malfunction/page",
    "PUT" to "/iot-malfunction/mark-pending",
    "PUT" to "/iot-malfunction/mark-processing",
    "PUT" to "/iot-malfunction/mark-processed",
    "PUT" to "/iot-malfunction/mark-cancelled",
    "POST" to "/iot-repair-task/create",
    "GET" to "/iot-repair-task/get",
    "GET" to "/iot-repair-task/page",
    "GET" to "/iot-repair-task/my-history",
    "PUT" to "/iot-repair-task/mark-pending",
    "PUT" to "/iot-repair-task/mark-processing",
    "PUT" to "/iot-repair-task/mark-completed",
    "PUT" to "/iot-repair-task/mark-cancelled",
)
private val EXPECTED_SUMMARIES = setOf(
    "创建故障上报",
    "查询故障上报",
    "分页查询故障上报",
    "故障上报标记待处理",
    "故障上报标记处理中",
    "故障上报标记已处理",
    "故障上报标记已取消",
    "创建维修任务",
    "查询维修任务",
    "分页查询维修任务",
    "查询我的维修历史",
    "维修任务退回待处理",
    "维修任务标记处理中",
    "维修任务标记已完成",
    "维修任务标记已取消",
)
private val REPAIR_PERMISSIONS = setOf(
    "GET:/iot-malfunction/**",
    "POST:/iot-malfunction/**",
    "PUT:/iot-malfunction/**",
    "GET:/iot-repair-task/**",
    "POST:/iot-repair-task/**",
    "PUT:/iot-repair-task/**",
)
private const val MALFUNCTION_BODY =
    """{"deviceId":31,"faultType":"motor","faultLocation":"泵房","urgentStatus":"high","faultDescription":"异响"}"""
