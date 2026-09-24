package site.addzero.starter.studio

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.koin.dsl.koinApplication
import org.koin.dsl.module
import site.addzero.starter.web.ApiRoutePrefix
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class StudioOpenApiControllerTest {
    @Test
    fun `exposes OpenAPI document inside the studio protocol boundary`() = testApplication {
        val koin = koinApplication { modules(module { }) }.koin

        application {
            routing {
                route("/studio/api") {
                    StudioOpenApiController(koin, ApiRoutePrefix.parse("/admin-api")).install(this)
                }
            }
        }

        val response = client.get("/studio/api/openapi/v3/api-docs")

        assertEquals(200, response.status.value)
        val document = response.bodyAsText()
        assertTrue(document.contains("\"openapi\""), "响应必须是 OpenAPI 文档")
    }
}
