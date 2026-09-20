package site.addzero.biz.iot.stats
import site.addzero.iot.driver.*

import site.addzero.biz.iot.stats.generated.dto.IotDashboardStatsOutput
import site.addzero.biz.iot.stats.generated.dto.IotDeviceDistributionPointOutput
import site.addzero.biz.iot.stats.generated.dto.IotDeviceMessageStatsOutput
import site.addzero.biz.iot.stats.generated.dto.IotDeviceStatsOutput
import site.addzero.biz.iot.stats.generated.dto.IotOnlineStatsOutput
import site.addzero.biz.iot.stats.generated.dto.IotProductStatsOutput
import site.addzero.biz.iot.stats.generated.dto.IotStatsOverviewOutput
import site.addzero.biz.iot.stats.generated.dto.IotStatsTimePointOutput
import site.addzero.biz.iot.stats.generated.service.IotStatsService
import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.stats.controller.IotStatsController
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary

class IotStatsControllerTest {
    @Test
    fun `serves stats routes with timestamp and JWT context`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingStatsService(callContextProvider)
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(7, 1, 9, setOf("GET:/iot/stats/**"), emptySet()),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    IotStatsController(service).install(this)
                }
            }
        }

        val responses = listOf(
            client.get("/iot/stats/dashboard?startTime=1000&endTime=2000") { bearerAuth(token) },
            client.get("/iot/stats/overview") { bearerAuth(token) },
            client.get("/iot/stats/message-trend?startTime=3000&endTime=4000") { bearerAuth(token) },
            client.get("/iot/stats/device-distribution") { bearerAuth(token) },
        )

        responses.forEach { response -> assertEquals(HttpStatusCode.OK, response.status) }
        val mapper = jacksonObjectMapper()
        responses.forEach { response -> assertEquals(0, mapper.readTree(response.body<String>())["code"].asInt()) }
        assertEquals(3000L, service.startTime)
        assertEquals(4000L, service.endTime)
        assertTrue(service.contexts.all { context -> context.userId == 7L && context.visitTenantId == 9L })
    }
}

private class RecordingStatsService(
    private val callContextProvider: RequestCallContextProvider,
) : IotStatsService {
    val contexts = mutableListOf<CallContext>()
    var startTime: Long? = null
    var endTime: Long? = null

    override suspend fun dashboard(startTime: Long?, endTime: Long?): IotDashboardStatsOutput {
        record(startTime, endTime)
        return IotDashboardStatsOutput(EMPTY_PRODUCT, EMPTY_DEVICE, EMPTY_ONLINE, EMPTY_MESSAGE, emptyList(), emptyList())
    }

    override suspend fun overview(): IotStatsOverviewOutput {
        contexts += callContextProvider.current
        return IotStatsOverviewOutput(EMPTY_PRODUCT, EMPTY_DEVICE, EMPTY_ONLINE, EMPTY_MESSAGE)
    }

    override suspend fun messageTrend(
        startTime: Long?,
        endTime: Long?,
    ): List<IotStatsTimePointOutput> {
        record(startTime, endTime)
        return emptyList()
    }

    override suspend fun deviceDistribution(): List<IotDeviceDistributionPointOutput> {
        contexts += callContextProvider.current
        return emptyList()
    }

    private fun record(startTime: Long?, endTime: Long?) {
        this.startTime = startTime
        this.endTime = endTime
        contexts += callContextProvider.current
    }
}

private val EMPTY_PRODUCT = IotProductStatsOutput(0, 0, 0)
private val EMPTY_DEVICE = IotDeviceStatsOutput(0, 0, 0, 0, 0)
private val EMPTY_ONLINE = IotOnlineStatsOutput(0, 0)
private val EMPTY_MESSAGE = IotDeviceMessageStatsOutput(0, 0)
