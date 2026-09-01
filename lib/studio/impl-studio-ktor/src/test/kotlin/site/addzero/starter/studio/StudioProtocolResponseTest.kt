package site.addzero.starter.studio

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.server.application.call
import io.ktor.server.application.install
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.studio.metadata.CommonResult as StudioResult
import tools.jackson.module.kotlin.jacksonObjectMapper
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse

class StudioProtocolResponseTest {
    private val objectMapper = jacksonObjectMapper()

    @Test
    fun `Studio 协议不被宿主成功包络重复包装`() = testApplication {
        application {
            configurePlatformWeb()
            install(StudioProtocolResponse)
            routing {
                get("/studio/config") {
                    val response = mapOf("contributorId" to "example-app")
                    call.respond(response)
                }
                get("/studio/api/metadata") {
                    val response = StudioResult(0, "", mapOf("id" to 7))
                    call.respond(response)
                }
                get("/console/catalog") {
                    val response = mapOf("status" to "ok")
                    call.respond(response)
                }
                get("/application") {
                    val response = mapOf("status" to "UP")
                    call.respond(response)
                }
            }
        }

        val config = objectMapper.readTree(client.get("/studio/config").bodyAsText())
        val metadata = objectMapper.readTree(client.get("/studio/api/metadata").bodyAsText())
        val console = objectMapper.readTree(client.get("/console/catalog").bodyAsText())
        val application = objectMapper.readTree(client.get("/application").bodyAsText())

        assertEquals("example-app", config["contributorId"].asString())
        assertFalse(config.has("code"))
        assertEquals(0, metadata["code"].asInt())
        assertEquals(7, metadata["data"]["id"].asInt())
        assertFalse(metadata["data"].has("code"))
        assertEquals("ok", console["status"].asString())
        assertFalse(console.has("code"))
        assertEquals(0, application["code"].asInt())
        assertEquals("UP", application["data"]["status"].asString())
    }
}
