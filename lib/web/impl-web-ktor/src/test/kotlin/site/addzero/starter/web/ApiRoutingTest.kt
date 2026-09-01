package site.addzero.starter.web

import io.ktor.client.request.get
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.call
import io.ktor.server.config.MapApplicationConfig
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class ApiRoutingTest {
    @Test
    fun `根路径和多段前缀会被规范化`() {
        assertEquals(ApiRoutePrefix.ROOT, ApiRoutePrefix.parse(null))
        assertEquals(ApiRoutePrefix.ROOT, ApiRoutePrefix.parse(" / "))
        assertEquals("/admin-api/system/user", ApiRoutePrefix.parse("/admin-api").prepend("/system/user"))
        assertEquals("/gateway/admin/system/user", ApiRoutePrefix.parse("/gateway/admin").prepend("/system/user"))
    }

    @Test
    fun `拒绝不能作为 URL 路径的 API 前缀`() {
        listOf("admin-api", "/admin-api/", "/admin api", "/admin-api?tenant=1").forEach { value ->
            assertThrows(IllegalArgumentException::class.java) {
                ApiRoutePrefix.parse(value)
            }
        }
    }

    @Test
    fun `从宿主配置读取并挂载 HTTP API 前缀`() = testApplication {
        val config = ApplicationConfigApiRoutingConfigSpi(
            MapApplicationConfig("app.web.apiPrefix" to "/admin-api"),
        )
        application {
            routing {
                installApiControllers(config.prefix) {
                    get("/ping") {
                        call.respondText("pong")
                    }
                }
            }
        }

        assertEquals(HttpStatusCode.NotFound, client.get("/ping").status)
        assertEquals(HttpStatusCode.OK, client.get("/admin-api/ping").status)
    }
}
