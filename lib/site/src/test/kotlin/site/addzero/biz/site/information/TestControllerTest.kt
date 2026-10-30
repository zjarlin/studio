package site.addzero.biz.site.information

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.site.test.generated.controller.TestController
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper

class TestControllerTest {
    @Test
    fun `handwritten controller keeps query route`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                TestController().install(this)
            }
        }

        val queryResponse = client.get("/test/test1?id=42")
        val mapper = jacksonObjectMapper()
        val queryBody = mapper.readTree(queryResponse.bodyAsText())

        assertEquals(0, queryBody["code"].asInt())
        assertEquals("test1 42", queryBody["data"].asString())
    }
}
