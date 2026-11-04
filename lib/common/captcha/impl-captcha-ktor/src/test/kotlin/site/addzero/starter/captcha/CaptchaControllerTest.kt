package site.addzero.starter.captcha

import com.anji.captcha.model.common.ResponseModel
import com.anji.captcha.model.vo.CaptchaVO
import io.ktor.client.call.body
import io.ktor.client.request.get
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
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.koin.dsl.module
import org.koin.ktor.plugin.Koin
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.starter.installStarters
import site.addzero.starter.security.AuthenticationRequestVerification
import site.addzero.starter.web.ApplicationConfigApiRoutingConfigSpi
import site.addzero.starter.web.ApplicationConfigWebConfigSpi
import site.addzero.starter.web.WebStarter
import tools.jackson.module.kotlin.jacksonObjectMapper

class CaptchaControllerTest {
    @Test
    fun `关闭验证码仍公开配置且不获取验证码服务`() = testApplication {
        val config = ApplicationConfigCaptchaConfigSpi(
            MapApplicationConfig("app.captcha.enabled" to "false", "app.captcha.type" to "clickWord"),
        )
        val apiRoutingConfig = ApplicationConfigApiRoutingConfigSpi(
            MapApplicationConfig("app.web.apiPrefix" to "/custom-api"),
        )
        val starter = CaptchaStarter(config, apiRoutingConfig)
        application {
            install(Koin) {
                modules(module {
                    single<BehaviorCaptchaService> { error("关闭验证码时不应获取验证码服务") }
                })
            }
            installStarters(listOf(
                starter,
                WebStarter(ApplicationConfigWebConfigSpi(MapApplicationConfig()), RequestCallContextProvider()),
            ))
        }

        val response = client.get("/custom-api/system/captcha/config")
        val json = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(0, json["code"].asInt())
        assertFalse(json["data"]["enabled"].asBoolean())
        assertEquals("clickWord", json["data"]["type"].asString())
        assertEquals(HttpStatusCode.NotFound, client.post("/custom-api/system/captcha/get").status)
        assertEquals(HttpStatusCode.NotFound, client.post("/custom-api/system/captcha/check").status)
    }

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

        val configuration = client.get("/admin-api/system/captcha/config")
        val configurationJson = jacksonObjectMapper().readTree(configuration.body<String>())
        assertEquals(0, configurationJson["code"].asInt())
        assertTrue(configurationJson["data"]["enabled"].asBoolean())
        assertEquals("blockPuzzle", configurationJson["data"]["type"].asString())
        assertNull(service.getCommand)
        assertNull(service.checkCommand)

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

        val check = client.post("/admin-api/system/captcha/check") {
            contentType(ContentType.Application.Json)
            setBody("""{"captchaType":"blockPuzzle","token":"token","pointJson":"encrypted-point"}""")
        }
        val checked = jacksonObjectMapper().readTree(check.body<String>())
        assertEquals("0000", checked["repCode"].asString())
        assertEquals("token", service.checkCommand?.token)
        assertEquals("encrypted-point", service.checkCommand?.pointJson)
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
    var checkCommand: CaptchaVO? = null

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

    override fun check(command: CaptchaVO): ResponseModel {
        checkCommand = command
        return ResponseModel.success()
    }

    override fun verify(verification: String?) {
        this.verification = verification
    }
}
