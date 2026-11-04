package site.addzero.platform.web

import io.ktor.client.statement.bodyAsText
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.core.LoginPrincipal

class RequestCallContextProviderTest {
    @Test
    fun `provides authenticated context after dispatcher switch and clears it after request`() = testApplication {
        val provider = RequestCallContextProvider()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf("GET:/context"),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = provider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    get("/context") {
                        val context = withContext(Dispatchers.Default) { provider.current }
                        call.respondText("${context.userId}:${context.visitTenantId}")
                    }
                }
            }
        }

        val response = client.get("/context") { bearerAuth(token) }

        assertEquals("7:9", response.bodyAsText())
        assertEquals(null, provider.current.principal)
    }
}
