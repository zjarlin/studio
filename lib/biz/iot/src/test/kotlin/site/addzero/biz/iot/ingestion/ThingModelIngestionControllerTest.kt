package site.addzero.biz.iot.ingestion

import io.ktor.client.call.body
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import kotlin.test.Test
import kotlin.test.assertEquals
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.platformObjectMapper
import site.addzero.iot.driver.IotEventEnvelope
import site.addzero.iot.driver.IotEventType

class ThingModelIngestionControllerTest {
    private val mapper = platformObjectMapper()

    @Test
    fun `accepts gateway pushes and returns per-event decisions`() = testApplication {
        val service = object : InboundIngestionService {
            override suspend fun ingest(request: InboundIngestionRequest): InboundIngestionResult {
                assertEquals("device-1", request.sourceNodeKey)
                return InboundIngestionResult(
                    accepted = 1,
                    ignored = 0,
                    events = listOf(InboundEventResult("PROPERTY_REPORTED", "temperature", true)),
                )
            }
        }
        application {
            configurePlatformWeb()
            routing { ThingModelIngestionController(service).install(this) }
        }

        val response = client.post("/iot/thing-ingestion/ingest") {
            header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
            setBody("""{"sourceNodeKey":"device-1","channel":"/report","payload":"{}"}""")
        }
        val body = mapper.readTree(response.body<String>())

        assertEquals(0, body["code"].intValue())
        assertEquals(1, body["data"]["accepted"].intValue())
        assertEquals("temperature", body["data"]["events"][0]["thingIdentifier"].stringValue())
    }

    @Test
    fun `generic mappings use binding context while codecs use connection context`() {
        val binding = mapper.readTree("""{"recordsPath":"${'$'}.data"}""")
        val connection = mapper.readTree("""{"devicesField":"devs"}""")

        assertEquals(binding, selectDecodeConfiguration(null, binding, connection))
        assertEquals(connection, selectDecodeConfiguration("SIXIN_WG", binding, connection))
    }

    @Test
    fun `generic mapping keeps mapped source keys while proprietary codecs filter by requested device`() {
        val event = IotEventEnvelope(IotEventType.PROPERTY_REPORTED, "mapped-node", "temperature", null, 1)

        assertEquals(true, acceptsDecodedEvent(null, "device-1", event))
        assertEquals(false, acceptsDecodedEvent("SIXIN_WG", "device-1", event))
        assertEquals(true, acceptsDecodedEvent("SIXIN_WG", "mapped-node", event))
    }
}
