package site.addzero.biz.iot.prediction
import site.addzero.iot.driver.*

import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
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
import site.addzero.biz.iot.prediction.generated.controller.PowerFaultPredictionApplicationController
import site.addzero.biz.iot.prediction.generated.dto.PowerFaultPredictionProcessInput
import site.addzero.biz.iot.prediction.generated.service.PowerFaultPredictionApplicationService
import site.addzero.biz.iot.runtimeApiContract
import site.addzero.biz.iot.runtimeModelContract
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.lowcode.LowcodeContractResolver
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.LowcodeRuntimeValidator
import site.addzero.platform.lowcode.StandardLowcodeValidationRuleExecutor
import site.addzero.platform.lowcode.generator.LowcodeOperationImplementation
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary
import tools.jackson.module.kotlin.jacksonObjectMapper

class PowerFaultPredictionControllerTest {
    @Test
    fun `metadata owns processing routes and request validation`() {
        val contract = runtimeApiContract(CONTRACT_CODE)
        val operations = contract.customOperations.associateBy { operation -> operation.operationCode }
        val process = operations.getValue("process")
        val startProcessing = operations.getValue("startProcessing")
        val input = contract.dtoSchemas.single { schema -> schema.ref.dtoCode == PROCESS_INPUT_CODE }
        val entityContract = runtimeModelContract("powerFaultPrediction")

        assertEquals("/ai/power/fault-prediction", contract.path)
        assertEquals(setOf("process", "startProcessing"), operations.keys)
        assertTrue("GET" in entityContract.enabledOperations)
        assertTrue("PAGE" in entityContract.enabledOperations)
        assertEquals(LowcodeOperationImplementation.GENERATED, process.implementation)
        assertEquals(LowcodeOperationImplementation.GENERATED, startProcessing.implementation)
        assertTrue(process.authenticated && process.callContext)
        assertTrue(startProcessing.authenticated && startProcessing.callContext)
        assertEquals(PROCESS_INPUT_CODE, process.requestBody?.schema?.typeRef?.dtoCode)
        assertEquals(setOf("processDescription"), input.required)
        assertEquals("notBlank", input.validations.getValue("processDescription").single().code)
    }

    @Test
    fun `generated controller delegates processing with typed id and tenant context`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingPowerFaultPredictionService(callContextProvider)
        val tokenService = testTokenService()
        val token = tokenService.issue(testPrincipal()).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    PowerFaultPredictionApplicationController(
                        service,
                        PREDICTION_CONTRACT_RESOLVER,
                        predictionValidator(),
                    ).install(this)
                }
            }
        }

        val start = client.put("/ai/power/fault-prediction/start-processing?id=21") { bearerAuth(token) }
        val process = client.put("/ai/power/fault-prediction/process?id=21") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("""{"processDescription":"现场复核完成"}""")
        }
        val mapper = jacksonObjectMapper()

        assertEquals(HttpStatusCode.OK, start.status)
        assertEquals(HttpStatusCode.OK, process.status)
        assertTrue(mapper.readTree(start.body<String>())["data"].asBoolean())
        assertTrue(mapper.readTree(process.body<String>())["data"].asBoolean())
        assertEquals(21L, service.startId)
        assertEquals(21L, service.processId)
        assertEquals("现场复核完成", service.processRequest?.processDescription)
        assertEquals(setOf(9L), service.contexts.mapNotNull(CallContext::visitTenantId).toSet())
        assertEquals(setOf(7L), service.contexts.mapNotNull(CallContext::userId).toSet())
    }

    @Test
    fun `metadata validation rejects blank description before invoking service`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingPowerFaultPredictionService(callContextProvider)
        val tokenService = testTokenService()
        val token = tokenService.issue(testPrincipal()).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    PowerFaultPredictionApplicationController(
                        service,
                        PREDICTION_CONTRACT_RESOLVER,
                        predictionValidator(),
                    ).install(this)
                }
            }
        }

        val response = client.put("/ai/power/fault-prediction/process?id=21") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("""{"processDescription":"   "}""")
        }
        val body = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(400, body["code"].asInt())
        assertEquals("处理描述不能为空", body["msg"].stringValue())
        assertNull(service.processId)
        assertTrue(service.contexts.isEmpty())
    }

    @Test
    fun `typed id delegate rejects missing id before invoking service`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingPowerFaultPredictionService(callContextProvider)
        val tokenService = testTokenService()
        val token = tokenService.issue(testPrincipal()).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    PowerFaultPredictionApplicationController(
                        service,
                        PREDICTION_CONTRACT_RESOLVER,
                        predictionValidator(),
                    ).install(this)
                }
            }
        }

        val response = client.put("/ai/power/fault-prediction/start-processing") { bearerAuth(token) }
        val body = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(400, body["code"].asInt())
        assertNull(service.startId)
        assertTrue(service.contexts.isEmpty())
    }
}

private fun testTokenService(): JwtTokenService =
    JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))

private fun testPrincipal(): LoginPrincipal = LoginPrincipal(
    userId = 7,
    userType = 1,
    tenantId = 9,
    permissions = setOf("PUT:/ai/power/fault-prediction/**"),
    roles = emptySet(),
)

private fun predictionValidator(): LowcodeRuntimeValidator = LowcodeRuntimeValidator(
    PREDICTION_CONTRACT_RESOLVER,
    listOf(StandardLowcodeValidationRuleExecutor()),
)

private const val CONTRACT_CODE = "powerFaultPredictionApplication"
private const val PROCESS_INPUT_CODE = "powerFaultPredictionProcessInput"
private val PREDICTION_CONTRACT_RESOLVER = object : LowcodeContractResolver {
    override fun requireModel(modelCode: String): LowcodeRestContract =
        error("测试不解析实体契约: $modelCode")

    override fun requireContract(contractCode: String): LowcodeRestContract = runtimeApiContract(contractCode)
}

private class RecordingPowerFaultPredictionService(
    private val callContextProvider: RequestCallContextProvider,
) : PowerFaultPredictionApplicationService {
    var startId: Long? = null
    var processId: Long? = null
    var processRequest: PowerFaultPredictionProcessInput? = null
    val contexts = mutableListOf<CallContext>()

    override suspend fun startProcessing(id: Long): Boolean {
        contexts += callContextProvider.current
        startId = id
        return true
    }

    override suspend fun process(
        id: Long,
        request: PowerFaultPredictionProcessInput,
    ): Boolean {
        contexts += callContextProvider.current
        processId = id
        processRequest = request
        return true
    }
}
