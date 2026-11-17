package site.addzero.biz.iot.ingestion

import io.ktor.client.call.body
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.iot.driver.IotEventEnvelope
import site.addzero.iot.driver.IotEventType
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.platformObjectMapper

class InboundThingModelIngestionControllerTest {
    private val mapper = platformObjectMapper()

    @Test
    fun `anonymous gateway inbound route works under the real admin prefix`() = testApplication {
        application {
            configurePlatformWeb()
            configureJwtAuthentication(JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters")))
            routing {
                apiSecurityBoundary {
                    route("/admin-api") {
                        InboundThingModelIngestionController(acceptingService()).install(this)
                    }
                }
            }
        }

        val response = client.post("/admin-api/iot/thing-ingestion/ingest") {
            header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
            setBody("""{"sourceNodeKey":"device-1","channel":"/report","payload":"{}"}""")
        }
        val body = mapper.readTree(response.body<String>())

        assertEquals(0, body["code"].intValue())
        assertEquals(1, body["data"]["accepted"].intValue())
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
        val generic = IngestionRoute(1, null, 1, 1, null, mapper.createObjectNode(), mapper.createObjectNode())
        val vendor = generic.copy(capabilityKey = "SIXIN_WG", sourceNodeKey = "device-1")

        assertEquals(true, acceptsDecodedEvent(generic, event))
        assertEquals(false, acceptsDecodedEvent(vendor, event))
        assertEquals(true, acceptsDecodedEvent(vendor, event.copy(sourceNodeKey = "device-1")))
    }

    @Test
    fun `generic mappings leave identifier filtering to the thing-model whitelist`() {
        val event = IotEventEnvelope(IotEventType.PROPERTY_REPORTED, "device-1", "DD02", null, 1)
        val binding = mapper.createObjectNode().apply { put("thingIdentifier", "DD01") }
        // 通用字段映射由 identifierPrefix 批量产出 DD01~DDNN，单个 thingIdentifier 不应掐掉其它属性。
        val generic = IngestionRoute(1, null, 1, 0, null, binding, mapper.createObjectNode())

        assertEquals(true, acceptsDecodedEvent(generic, event))
    }

    @Test
    fun `filters proprietary events by binding thing identifier and source node`() {
        val event = IotEventEnvelope(IotEventType.PROPERTY_REPORTED, "device-1", "YX36", null, 1)
        val binding = mapper.createObjectNode().apply {
            put("sourceNodeKey", "device-1")
            put("thingIdentifier", "YX36")
        }
        val route = IngestionRoute(1, null, 1, 1, "SIXIN_WG", binding, mapper.createObjectNode())

        assertEquals(true, acceptsDecodedEvent(route, event))
        assertEquals(false, acceptsDecodedEvent(route, event.copy(thingIdentifier = "YC2")))
        assertEquals(false, acceptsDecodedEvent(route, event.copy(sourceNodeKey = "device-2")))
    }

    private fun acceptingService() = object : InboundIngestionService {
        override suspend fun ingest(request: InboundIngestionRequest): InboundIngestionResult = InboundIngestionResult(
            accepted = 1,
            ignored = 0,
            events = listOf(InboundEventResult("PROPERTY_REPORTED", "temperature", true)),
        )

        override suspend fun ingestConnection(
            connectionBindingId: Long,
            channel: String,
            payload: String,
            payloadEncoding: site.addzero.iot.driver.PayloadEncoding,
            attributes: Map<String, String>,
        ): InboundIngestionResult = error("not used")
    }
}
