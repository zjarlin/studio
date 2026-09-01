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

class AuthSmsControllerTest {
    @Test
    fun `serves sms login send code and password reset routes`() = testApplication {
        val service = RecordingAuthSmsService()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        application {
            configurePlatformWeb()
            routing {
                val controller = AuthSmsController(
                    providers = listOf(service),
                    tokenService = tokenService,
                    authenticationRequestVerification = AuthenticationRequestVerification(emptyList()),
                )
                controller.install(this)
            }
        }

        val login = client.post("/system/auth/sms-login") {
            contentType(ContentType.Application.Json)
            setBody("""{"mobile":"13800138000","code":"123456"}""")
        }
        val send = client.post("/system/auth/send-sms-code") {
            contentType(ContentType.Application.Json)
            setBody("""{"mobile":"13800138000","scene":21}""")
        }
        val reset = client.post("/system/auth/reset-password") {
            contentType(ContentType.Application.Json)
            setBody("""{"mobile":"13800138000","code":"123456","password":"newpass"}""")
        }

        val mapper = jacksonObjectMapper()
        val loginJson = mapper.readTree(login.body<String>())
        assertEquals(0, loginJson["code"].asInt())
        assertEquals(8L, loginJson["data"]["userId"].asLong())
        assertFalse(loginJson["data"]["accessToken"].asString().isBlank())
        assertEquals(true, mapper.readTree(send.body<String>())["data"].asBoolean())
        assertEquals(true, mapper.readTree(reset.body<String>())["data"].asBoolean())
        assertEquals(21, service.scene)
        assertEquals("newpass", service.password)
        assertFalse(service.clientIp.isNullOrBlank())
    }
}

private class RecordingAuthSmsService : SmsAuthenticationProvider {
    var scene: Int? = null
    var password: String? = null
    var clientIp: String? = null

    override suspend fun login(mobile: String?, code: String?, usedIp: String): SmsLoginIdentity =
        SmsLoginIdentity(
            userId = 8,
            userType = 2,
            tenantId = 9,
            permissions = setOf("GET:/system/user/**"),
            roles = setOf("admin"),
        ).also { clientIp = usedIp }

    override suspend fun sendCode(mobile: String?, scene: Int?, createIp: String): Boolean {
        this.scene = scene
        clientIp = createIp
        return true
    }

    override suspend fun resetPassword(
        mobile: String?,
        code: String?,
        password: String?,
        usedIp: String,
    ): Boolean {
        this.password = password
        clientIp = usedIp
        return true
    }
}
