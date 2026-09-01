package site.addzero.starter.captcha

import com.anji.captcha.model.common.ResponseModel
import com.anji.captcha.model.vo.CaptchaVO
import io.ktor.client.call.body
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.application.install
import io.ktor.server.config.MapApplicationConfig
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Test
import org.koin.dsl.module
import org.koin.ktor.plugin.Koin
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.starter.security.AuthenticationRequestVerification
import site.addzero.starter.web.ApplicationConfigApiRoutingConfigSpi
import tools.jackson.module.kotlin.jacksonObjectMapper

class CaptchaControllerTest {
    @Test
    fun `starter 在宿主 API 前缀下返回前端可消费的验证码`() = testApplication {
        val service = RecordingBehaviorCaptchaService()
        val config = ApplicationConfigCaptchaConfigSpi(
            MapApplicationConfig("app.captcha.enabled" to "true"),
        )
        val apiRoutingConfig = ApplicationConfigApiRoutingConfigSpi(
            MapApplicationConfig("app.web.apiPrefix" to "/admin-api"),
        )
        application {
            install(Koin) {
                modules(module { single<BehaviorCaptchaService> { service } })
            }
            configurePlatformWeb()
            CaptchaStarter(config, apiRoutingConfig).install(this)
        }

        val response = client.post("/admin-api/system/captcha/get") {
            contentType(ContentType.Application.Json)
            setBody("""{"captchaType":"blockPuzzle","clientUid":"test-client"}""")
        }
        val json = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals("0000", json["repCode"].asString())
        assertFalse(json["repData"]["originalImageBase64"].asString().isBlank())
        assertFalse(json["repData"]["jigsawImageBase64"].asString().isBlank())
        assertFalse(json["repData"]["token"].asString().isBlank())
        assertNotNull(json["repData"]["secretKey"])
        assertEquals("test-client", service.getCommand?.clientUid)
    }

    @Test
    fun `通过 Security 校验链委托验证码二次校验`() {
        val service = RecordingBehaviorCaptchaService()
        val verification = AuthenticationRequestVerification(listOf(service))

        verification.verify("verified-token")

        assertEquals("verified-token", service.verification)
    }
}

private class RecordingBehaviorCaptchaService : BehaviorCaptchaService {
    var verification: String? = null
    var getCommand: CaptchaVO? = null

    override fun get(command: CaptchaVO): ResponseModel {
        getCommand = command
        return ResponseModel.successData(
            CaptchaVO().apply {
                originalImageBase64 = "original"
                jigsawImageBase64 = "jigsaw"
                token = "token"
                secretKey = "secret"
            },
        )
    }

    override fun check(command: CaptchaVO): ResponseModel = ResponseModel.success()

    override fun verify(verification: String?) {
        this.verification = verification
    }
}
