package site.addzero.biz.iot.alarm
import site.addzero.iot.driver.*

import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.alarm.generated.controller.IotFaultAlarmOperationController
import site.addzero.biz.iot.alarm.generated.controller.IotFaultAlarmController
import site.addzero.biz.iot.alarm.generated.entity.IotFaultAlarm
import site.addzero.biz.iot.alarm.generated.service.IotFaultAlarmService
import site.addzero.biz.iot.alarm.generated.service.IotFaultAlarmOperationService
import site.addzero.biz.iot.alarm.generated.service.ProcessRequest
import site.addzero.biz.iot.alarm.generated.service.StatisticsResponse
import site.addzero.biz.iot.runtimeApiContract
import site.addzero.biz.iot.runtimeModelContract
import site.addzero.platform.core.PageResult
import java.lang.reflect.Proxy
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.lowcode.LowcodeContractResolver
import site.addzero.platform.lowcode.toCrudExcelSpec
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary
import tools.jackson.module.kotlin.jacksonObjectMapper

class IotFaultAlarmContractTest {
    @Test
    fun `真实告警控制器安装分页并传递筛选条件`() = testApplication {
        val contexts = RequestCallContextProvider()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(LoginPrincipal(
            userId = 7, userType = 1, tenantId = 9,
            permissions = setOf("GET:/iot/fault-alarm/**"), roles = emptySet(),
        )).accessToken
        var pageArguments: List<Any?> = emptyList()
        val service = Proxy.newProxyInstance(
            IotFaultAlarmService::class.java.classLoader,
            arrayOf(IotFaultAlarmService::class.java),
        ) { _, method, args ->
            when (method.name) {
                "getContract" -> runtimeModelContract("iotFaultAlarm")
                "getEntityClass" -> IotFaultAlarm::class
                "getSpec" -> runtimeModelContract("iotFaultAlarm").excel!!.toCrudExcelSpec()
                "page" -> {
                    pageArguments = args.take(3)
                    assertEquals(9L, contexts.current.visitTenantId)
                    PageResult<IotFaultAlarm>(list = emptyList(), total = 0)
                }
                else -> error("分页测试不应调用 ${method.name}")
            }
        } as IotFaultAlarmService
        application {
            configurePlatformWeb(callContextProvider = contexts)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary { IotFaultAlarmController(service).install(this) }
            }
        }
        val response = client.get("/iot/fault-alarm/page?pageNo=2&pageSize=5&deviceName=pump&processStatus=PENDING") {
            bearerAuth(token)
        }
        assertEquals(HttpStatusCode.OK, response.status)
        val body = jacksonObjectMapper().readTree(response.body<String>())
        assertEquals(0, body["code"].asInt())
        assertEquals(0, body["data"]["list"].size())
        assertEquals(listOf(2, 5), pageArguments.take(2))
        assertEquals(mapOf("deviceName" to listOf("pump"), "processStatus" to listOf("PENDING")), pageArguments[2])
    }

    @Test
    fun `metadata declares process and statistics operations`() {
        val contract = runtimeApiContract(CONTRACT_CODE)
        val operations = contract.customOperations.associateBy { operation -> operation.operationCode }

        assertEquals("/iot/fault-alarm", contract.path)
        assertEquals(setOf("process", "statistics"), operations.keys)
        assertEquals("/iot/fault-alarm/process", operations.getValue("process").path)
        assertEquals("/iot/fault-alarm/statistics", operations.getValue("statistics").path)
        assertTrue(operations.values.all { operation -> operation.authenticated && operation.callContext })
        assertEquals(
            "iotFaultAlarmProcessorRef",
            operations.getValue("process").requestBody?.schema?.properties?.get("processor")?.typeRef?.dtoCode,
        )
        assertEquals(setOf("id"), contract.dtoSchemas.single().required)
        assertEquals(
            setOf("totalCount", "pendingCount", "processingCount", "processedCount"),
            operations.getValue("statistics").responseBody?.schema?.required,
        )
    }

    @Test
    fun `generated controller delegates process and statistics with tenant context`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingFaultAlarmOperationService(callContextProvider)
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf("GET:/iot/fault-alarm/**", "POST:/iot/fault-alarm/**"),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    IotFaultAlarmOperationController(service, FAULT_ALARM_CONTRACT_RESOLVER).install(this)
                }
            }
        }

        val processResponse = client.post("/iot/fault-alarm/process") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("{\"id\":21,\"processDescription\":\"现场复核完成\"}")
        }
        val statisticsResponse = client.get("/iot/fault-alarm/statistics") { bearerAuth(token) }
        val mapper = jacksonObjectMapper()
        val processBody = mapper.readTree(processResponse.body<String>())
        val statisticsBody = mapper.readTree(statisticsResponse.body<String>())

        assertEquals(HttpStatusCode.OK, processResponse.status)
        assertEquals(HttpStatusCode.OK, statisticsResponse.status)
        assertTrue(processBody["data"].asBoolean())
        assertEquals(4L, statisticsBody["data"]["totalCount"].asLong())
        assertEquals(21L, service.request?.id)
        assertEquals("现场复核完成", service.request?.processDescription)
        assertEquals(7L, service.contexts.last().userId)
        assertEquals(9L, service.contexts.last().visitTenantId)
    }
}

private const val CONTRACT_CODE = "iotFaultAlarmOperation"
private val FAULT_ALARM_CONTRACT_RESOLVER = object : LowcodeContractResolver {
    override fun requireModel(modelCode: String): LowcodeRestContract =
        error("测试不解析实体契约: $modelCode")

    override fun requireContract(contractCode: String): LowcodeRestContract = runtimeApiContract(contractCode)
}

private class RecordingFaultAlarmOperationService(
    private val callContextProvider: RequestCallContextProvider,
) : IotFaultAlarmOperationService {
    val contexts = mutableListOf<CallContext>()
    var request: ProcessRequest? = null

    override suspend fun process(request: ProcessRequest): Boolean {
        contexts += callContextProvider.current
        this.request = request
        return true
    }

    override suspend fun statistics(): StatisticsResponse {
        contexts += callContextProvider.current
        return StatisticsResponse(
            totalCount = 4,
            pendingCount = 1,
            processingCount = 1,
            processedCount = 2,
        )
    }
}
