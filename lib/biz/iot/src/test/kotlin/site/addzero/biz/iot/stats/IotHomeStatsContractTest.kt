package site.addzero.biz.iot.stats
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeApiContract

import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.stats.generated.service.IotHomeStatsService
import site.addzero.biz.iot.stats.generated.controller.IotHomeStatsController
import site.addzero.biz.iot.stats.generated.dto.DeviceStatusCountView
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.lowcode.LowcodeContractResolver
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary
import tools.jackson.module.kotlin.jacksonObjectMapper

class IotHomeStatsContractTest {
    @Test
    fun `metadata declares the complete authenticated status count response`() {
        val contract = runtimeApiContract("iotHomeStats")
        val operation = contract.customOperations.single()

        assertEquals("/iot/home", contract.path)
        assertEquals("/iot/home/statusCount", operation.path)
        assertTrue(operation.authenticated)
        assertTrue(operation.callContext)
        assertEquals("iotDeviceStatusCount", operation.responseBody?.schema?.typeRef?.dtoCode)
        assertEquals(
            setOf("total", "state0", "state1", "state2", "state3", "state4"),
            contract.dtoSchemas.single().required,
        )
    }

    @Test
    fun `generated controller passes the authenticated tenant context`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingHomeStatsService(callContextProvider)
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(7, 1, 9, setOf("GET:/iot/home/**"), emptySet()),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    IotHomeStatsController(service, HOME_STATS_CONTRACT_RESOLVER).install(this)
                }
            }
        }

        val response = client.get("/iot/home/statusCount") { bearerAuth(token) }
        val body = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(0, body["code"].asInt())
        assertEquals(6L, body["data"]["total"].asLong())
        assertEquals(9L, service.context?.visitTenantId)
    }
}

private val HOME_STATS_CONTRACT_RESOLVER = object : LowcodeContractResolver {
    override fun requireModel(modelCode: String): LowcodeRestContract =
        error("测试不解析实体契约: $modelCode")

    override fun requireContract(contractCode: String): LowcodeRestContract = runtimeApiContract(contractCode)
}

private class RecordingHomeStatsService(
    private val callContextProvider: RequestCallContextProvider,
) : IotHomeStatsService {
    var context: CallContext? = null

    override suspend fun getDeviceStatusCount(): DeviceStatusCountView {
        this.context = callContextProvider.current
        return DeviceStatusCountView(
            total = 6,
            state0 = 1,
            state1 = 2,
            state2 = 3,
            state3 = 0,
            state4 = 0,
        )
    }
}
