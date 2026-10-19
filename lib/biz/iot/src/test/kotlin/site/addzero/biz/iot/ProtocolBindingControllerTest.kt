package site.addzero.biz.iot

import io.ktor.client.call.body
import io.ktor.client.request.delete
import io.ktor.client.request.bearerAuth
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import kotlin.test.Test
import kotlin.test.assertEquals
import site.addzero.biz.iot.driver.binding.generated.controller.IotDriverBindingController
import site.addzero.biz.iot.driver.binding.generated.entity.IotDriverBinding
import site.addzero.biz.iot.driver.binding.generated.service.IotDriverBindingService
import site.addzero.biz.iot.driver.binding.generated.controller.IotThingBindingController
import site.addzero.biz.iot.driver.binding.generated.entity.IotThingBinding
import site.addzero.biz.iot.driver.binding.generated.service.IotThingBindingService
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper

class ProtocolBindingControllerTest {
    @Test
    fun `协议接入绑定通过真实 Controller 安装写入路由`() = testApplication {
        val driver = RecordingDriverBindingService()
        val thing = RecordingThingBindingService()
        val tokens = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokens.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf("DELETE:/iot/driver-binding/**", "DELETE:/iot/thing-binding/**"),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokens)
            routing {
                apiSecurityBoundary {
                    IotDriverBindingController(driver).install(this)
                    IotThingBindingController(thing).install(this)
                }
            }
        }

        val anonymousResponse = client.delete("/iot/driver-binding/delete?id=41")
        val anonymousBody = jacksonObjectMapper().readTree(anonymousResponse.body<String>())
        assertEquals(401, anonymousBody["code"].asInt())
        assertEquals(null, driver.deletedId)

        val driverResponse = client.delete("/iot/driver-binding/delete?id=41") { bearerAuth(token) }
        val thingResponse = client.delete("/iot/thing-binding/delete?id=42") { bearerAuth(token) }

        assertEquals(HttpStatusCode.OK, driverResponse.status)
        assertEquals(HttpStatusCode.OK, thingResponse.status)
        assertEquals(0, jacksonObjectMapper().readTree(driverResponse.body<String>())["code"].asInt())
        assertEquals(0, jacksonObjectMapper().readTree(thingResponse.body<String>())["code"].asInt())
        assertEquals(41L, driver.deletedId)
        assertEquals(42L, thing.deletedId)
    }
}

private class RecordingDriverBindingService : TestIotCrudService<IotDriverBinding>(
    IotDriverBinding::class,
    "iotDriverBinding",
), IotDriverBindingService {
    var deletedId: Long? = null

    override suspend fun delete(id: Long): Boolean {
        deletedId = id
        return true
    }
}

private class RecordingThingBindingService : TestIotCrudService<IotThingBinding>(
    IotThingBinding::class,
    "iotThingBinding",
), IotThingBindingService {
    var deletedId: Long? = null

    override suspend fun delete(id: Long): Boolean {
        deletedId = id
        return true
    }
}
