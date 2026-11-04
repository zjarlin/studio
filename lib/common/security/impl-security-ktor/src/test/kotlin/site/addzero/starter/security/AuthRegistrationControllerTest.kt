package site.addzero.starter.security

import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configurePlatformWeb

class AuthRegistrationControllerTest {
    @Test
    fun `registers user and returns JWT login response`() = testApplication {
        val registrationService = RecordingUserRegistrationService()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val controller = AuthRegistrationController(
            listOf(registrationService),
            tokenService,
            AuthenticationRequestVerification(emptyList()),
        )
        application {
            configurePlatformWeb()
            routing { controller.install(this) }
        }

        val response = client.post("/system/auth/register") {
            contentType(ContentType.Application.Json)
            setBody(
                """{"username":"user2026","nickname":"新用户","password":"secret","mobile":"13800138000"}""",
            )
        }
        val json = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(0, json["code"].asInt())
        assertEquals(42L, json["data"]["userId"].asLong())
        assertFalse(json["data"]["accessToken"].asString().isBlank())
        assertEquals("user2026", registrationService.command?.username)
        assertEquals(42L, tokenService.verifyAccessToken(json["data"]["accessToken"].asString()).userId)
    }
}

private class RecordingUserRegistrationService : RegistrationProvider {
    var command: RegistrationCommand? = null

    override suspend fun register(command: RegistrationCommand): RegisteredIdentity {
        this.command = command
        return RegisteredIdentity(userId = 42, userType = 2, tenantId = null)
    }
}
