package site.addzero.biz.iot.threshold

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
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.TestIotCrudService
import site.addzero.biz.iot.threshold.generated.controller.IotThresholdConfigController
import site.addzero.biz.iot.threshold.generated.entity.IotThresholdConfig
import site.addzero.biz.iot.threshold.generated.service.IotThresholdConfigService
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper

class IotThresholdConfigControllerTest {
    @Test
    fun `兼容旧前端保存阈值请求`() = testApplication {
        val service = RecordingThresholdConfigService()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf("PUT:/iot/threshold-config/**"),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    IotThresholdConfigController(service).install(this)
                }
            }
        }

        val response = client.put("/iot/threshold-config/save") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody(SAVE_BODY)
        }
        val body = jacksonObjectMapper().readTree(response.body<String>())
        val saved = requireNotNull(service.saved)

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(0, body["code"].asInt())
        assertEquals("333", saved.alertRuleName)
        assertEquals(" undefined", saved.warningLabel)
        assertEquals("1", saved.cacle.mom)
        assertEquals("2", saved.cacle.momElectric)
        assertEquals("2", saved.cacle.momWater)
        assertEquals("2", saved.cacle.momBalance)
        assertEquals("0", saved.cacle.yoy)
        assertEquals("33", saved.cacle.yoyElectric)
        assertEquals("33", saved.cacle.yoyWater)
        assertEquals("2", saved.cacle.yoyBalance)
        assertEquals(2084161315516137472L, saved.deviceTypeDO?.id)
    }
}

private class RecordingThresholdConfigService : TestIotCrudService<IotThresholdConfig>(
    entityClass = IotThresholdConfig::class,
    modelCode = "iotThresholdConfig",
), IotThresholdConfigService {
    var saved: IotThresholdConfig? = null

    override suspend fun upsert(entity: IotThresholdConfig): IotThresholdConfig {
        saved = entity
        return entity
    }
}

private const val SAVE_BODY = """{"mom":"1","momElectric":2,"momWater":2,"momBalance":2,"yoy":0,"yoyElectric":33,"yoyWater":33,"yoyBalance":2,"warningLabel":" undefined","alertRuleName":"333","projectId":"6000000000000000022","deviceId":"2084161315516137472"}"""
