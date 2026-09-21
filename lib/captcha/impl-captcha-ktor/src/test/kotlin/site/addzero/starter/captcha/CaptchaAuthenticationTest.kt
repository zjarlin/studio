package site.addzero.starter.captcha

import io.ktor.client.call.body
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.server.config.MapApplicationConfig
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.starter.security.AuthPermissionInfoResp
import site.addzero.starter.security.AuthenticationRequestVerification
import site.addzero.starter.security.UserAuthenticator
import site.addzero.starter.security.installAuthenticationController
import site.addzero.starter.web.ApiRoutePrefix
import site.addzero.starter.web.installApiControllers
import tools.jackson.module.kotlin.jacksonObjectMapper

class CaptchaAuthenticationTest {
    @Test
    fun `启用后直接登录不能跳过验证码或提交伪造凭证`() = testApplication {
        val config = ApplicationConfigCaptchaConfigSpi(MapApplicationConfig("app.captcha.enabled" to "true"))
        val captcha = CacheBackedBehaviorCaptchaService(config, InMemoryKeyValueCacheStore())
        val verifier = AuthenticationRequestVerification(listOf(captcha))
        val authenticator = RecordingLoginAuthenticator()
        val tokens = JwtTokenService(JwtSettings("captcha-test-secret-with-at-least-32-characters"))
        application {
            configurePlatformWeb()
            routing {
                installApiControllers(ApiRoutePrefix.parse("/admin-api")) {
                    context(authenticator, tokens, verifier) {
                        installAuthenticationController()
                    }
                }
            }
        }

        for (payload in listOf(
            """{"username":"admin","password":"correct-password"}""",
            """{"username":"admin","password":"correct-password","captchaVerification":"forged-proof"}""",
        )) {
            val response = client.post("/admin-api/system/auth/login") {
                contentType(ContentType.Application.Json)
                setBody(payload)
            }
            val json = jacksonObjectMapper().readTree(response.body<String>())
            assertEquals(1_002_000_004, json["code"].asInt())
        }
        assertFalse(authenticator.called)
    }

    @Test
    fun `仅服务端关闭验证码时允许无验证码登录`() = testApplication {
        val config = ApplicationConfigCaptchaConfigSpi(MapApplicationConfig("app.captcha.enabled" to "false"))
        val captcha = CacheBackedBehaviorCaptchaService(config, InMemoryKeyValueCacheStore())
        val verifier = AuthenticationRequestVerification(listOf(captcha))
        val authenticator = RecordingLoginAuthenticator()
        val tokens = JwtTokenService(JwtSettings("captcha-test-secret-with-at-least-32-characters"))
        application {
            configurePlatformWeb()
            routing {
                installApiControllers(ApiRoutePrefix.parse("/admin-api")) {
                    context(authenticator, tokens, verifier) {
                        installAuthenticationController()
                    }
                }
            }
        }

        val response = client.post("/admin-api/system/auth/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"admin","password":"correct-password"}""")
        }
        val json = jacksonObjectMapper().readTree(response.body<String>())
        assertEquals(0, json["code"].asInt())
        assertFalse(json["data"]["accessToken"].asString().isBlank())
    }
}

private class RecordingLoginAuthenticator : UserAuthenticator {
    override val id = "captcha-test"
    var called = false

    override suspend fun authenticate(username: String, password: String): LoginPrincipal {
        called = true
        return LoginPrincipal(userId = 1, userType = 2, tenantId = 1, permissions = emptySet(), roles = emptySet())
    }

    override suspend fun permissionInfo(userId: Long): AuthPermissionInfoResp? = null
}
