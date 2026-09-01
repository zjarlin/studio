package site.addzero.biz.system.logger

import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.put
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.logger.generated.controller.ApiErrorLogController
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper

class LoggerControllerTest {
    @Test
    fun `update status passes JWT user and tenant to command`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val command = RecordingApiErrorLogCommands(callContextProvider)
        val crudService = TestApiErrorLogService()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 2,
                tenantId = 9,
                permissions = setOf(
                    "GET:/infra/api-error-log/**",
                    "PUT:/infra/api-error-log/**",
                ),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    ApiErrorLogController(crudService, command).install(this)
                }
            }
        }

        val response = client.put("/infra/api-error-log/update-status?id=11&processStatus=1") {
            bearerAuth(token)
        }
        val pageResponse = client.get("/infra/api-error-log/page?pageNo=2&pageSize=6") {
            bearerAuth(token)
        }
        val json = jacksonObjectMapper().readTree(response.body<String>())
        val pageJson = jacksonObjectMapper().readTree(pageResponse.body<String>())

        assertEquals(0, json["code"].asInt())
        assertEquals(true, json["data"].asBoolean())
        assertEquals(0, pageJson["code"].asInt())
        assertEquals(11L, command.id)
        assertEquals(1, command.processStatus)
        assertEquals(7L, command.context?.userId)
        assertEquals(9L, command.context?.visitTenantId)
        assertEquals(2, crudService.pageNo)
        assertEquals(6, crudService.pageSize)
    }
}

private class RecordingApiErrorLogCommands(
    private val callContextProvider: RequestCallContextProvider,
) : ApiErrorLogCommands {
    var id: Long? = null
    var processStatus: Int? = null
    var context: CallContext? = null

    override suspend fun updateProcessStatus(id: Long, processStatus: Int) {
        this.id = id
        this.processStatus = processStatus
        this.context = callContextProvider.current
    }
}
