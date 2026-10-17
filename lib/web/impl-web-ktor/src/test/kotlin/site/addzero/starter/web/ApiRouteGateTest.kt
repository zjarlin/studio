package site.addzero.starter.web

import io.ktor.client.request.get
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.install
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.web.ApiRouteGate
import site.addzero.platform.web.configurePlatformWeb

class ApiRouteGateTest {
    @Test
    fun `停用插件的接口返回 404，启用插件正常响应`() = testApplication {
        var deviceHandlerExecuted = false
        application {
            configurePlatformWeb()
            routing {
                installApiControllers(ApiRoutePrefix.ROOT, gate = DisabledDeviceGate) {
                    get("/iot/device/page") {
                        deviceHandlerExecuted = true
                        call.respondText("device")
                    }
                    get("/iot/repair/page") { call.respondText("repair") }
                }
            }
        }

        assertEquals(HttpStatusCode.NotFound, client.get("/iot/device/page").status)
        assertEquals(false, deviceHandlerExecuted, "停用插件的 Controller 不应被执行")
        assertEquals(HttpStatusCode.OK, client.get("/iot/repair/page").status)
    }

    @Test
    fun `停用插件的接口返回 404，启用插件正常响应（基础断言）`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installApiControllers(ApiRoutePrefix.ROOT, gate = DisabledDeviceGate) {
                    get("/iot/device/page") { call.respondText("device") }
                    get("/iot/repair/page") { call.respondText("repair") }
                }
            }
        }

        assertEquals(HttpStatusCode.NotFound, client.get("/iot/device/page").status)
        assertEquals(HttpStatusCode.OK, client.get("/iot/repair/page").status)
    }

    @Test
    fun `未提供准入实现时全部放行`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installApiControllers(ApiRoutePrefix.ROOT) {
                    get("/iot/device/page") { call.respondText("device") }
                }
            }
        }

        assertEquals(HttpStatusCode.OK, client.get("/iot/device/page").status)
    }

    @Test
    fun `带前缀时按去掉前缀后的路径判定`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installApiControllers(ApiRoutePrefix.parse("/admin-api"), gate = DisabledDeviceGate) {
                    get("/iot/device/page") { call.respondText("device") }
                    get("/iot/repair/page") { call.respondText("repair") }
                }
            }
        }

        assertEquals(HttpStatusCode.NotFound, client.get("/admin-api/iot/device/page").status)
        assertEquals(HttpStatusCode.OK, client.get("/admin-api/iot/repair/page").status)
    }

    private object DisabledDeviceGate : ApiRouteGate {
        override fun admits(routeKey: String): Boolean = !routeKey.startsWith("/iot/device")
    }
}
