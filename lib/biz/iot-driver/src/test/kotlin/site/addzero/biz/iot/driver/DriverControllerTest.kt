package site.addzero.biz.iot.driver
import site.addzero.iot.driver.*

import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import kotlin.test.Test
import kotlin.test.assertEquals
import site.addzero.biz.iot.ingestion.ThingModelIngestionRuntime
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.platformObjectMapper

class DriverControllerTest {
    private val mapper = platformObjectMapper()

    @Test
    fun `compatibility capability route is installed and returns empty success`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                val ingestionRuntime = ThingModelIngestionRuntime(mapper)
                val catalog = DriverCatalog(emptyList(), emptyList(), ingestionRuntime)
                DriverController(
                    catalog,
                    DriverConfigValidator(catalog, ingestionRuntime),
                ).install(this)
            }
        }

        val response = mapper.readTree(client.get("/iot/driver/capability-group-list").body<String>())

        assertEquals(0, response["code"].intValue())
        assertEquals(0, response["data"].size())
    }
}
