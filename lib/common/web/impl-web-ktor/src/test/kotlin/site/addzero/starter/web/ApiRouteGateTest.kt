package site.addzero.starter.web

import io.ktor.client.request.get
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.call
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.web.ApiRouteGate

class ApiRouteGateTest {
    @Test
    fun `停用插件的接口返回 404，且不执行 Controller`() = testApplication {
        var blockedHandlerExecuted = false
        application {
            routing {
                installApiControllers(ApiRoutePrefix.ROOT, gate = DisabledPluginGate) {
                    get("/example/resource/page") {
                        blockedHandlerExecuted = true
                        call.respondText("resource")
                    }
                    get("/example/other/page") { call.respondText("other") }
                }
            }
        }

        assertEquals(HttpStatusCode.NotFound, client.get("/example/resource/page").status)
        assertEquals(false, blockedHandlerExecuted, "停用插件的 Controller 不应被执行")
        assertEquals(HttpStatusCode.OK, client.get("/example/other/page").status)
    }

    @Test
    fun `未提供准入实现时全部放行`() = testApplication {
        application {
            routing {
                installApiControllers(ApiRoutePrefix.ROOT) {
                    get("/example/resource/page") { call.respondText("resource") }
                }
            }
        }

        assertEquals(HttpStatusCode.OK, client.get("/example/resource/page").status)
    }

    @Test
    fun `带前缀时按去掉前缀后的路径判定`() = testApplication {
        application {
            routing {
                installApiControllers(ApiRoutePrefix.parse("/admin-api"), gate = DisabledPluginGate) {
                    get("/example/resource/page") { call.respondText("resource") }
                    get("/example/other/page") { call.respondText("other") }
                }
            }
        }

        assertEquals(HttpStatusCode.NotFound, client.get("/admin-api/example/resource/page").status)
        assertEquals(HttpStatusCode.OK, client.get("/admin-api/example/other/page").status)
    }

    private object DisabledPluginGate : ApiRouteGate {
        override fun admits(routeKey: String): Boolean = !routeKey.startsWith("/example/resource")
    }
}
