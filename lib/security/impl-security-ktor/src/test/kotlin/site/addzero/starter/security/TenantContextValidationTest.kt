package site.addzero.starter.security

import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.server.application.call
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import tools.jackson.module.kotlin.jacksonObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.configureTenantContextValidation

class TenantContextValidationTest {
    @Test
    fun `租户上下文校验统一拒绝无效租户请求头`() = testApplication {
        application {
            configurePlatformWeb()
            configureTenantContextValidation()
            routing {
                get("/authorized") {
                    call.respondText("ok")
                }
            }
        }

        val response = client.get("/authorized") {
            header("tenant-id", "invalid")
        }
        val body = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(400, body["code"].asInt())
        assertEquals("请求头 tenant-id 必须是整数", body["msg"].asString())
    }
}
