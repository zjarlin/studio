package site.addzero.biz.iot.ingestion

import io.ktor.client.call.body
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import site.addzero.biz.iot.driver.DriverCatalog
import site.addzero.iot.driver.DriverConfigValidationRequest
import site.addzero.biz.iot.driver.DriverConfigValidator
import site.addzero.iot.driver.DriverDecodeRequest
import site.addzero.iot.driver.DriverEncodeRequest
import site.addzero.platform.web.platformObjectMapper
import site.addzero.platform.web.configurePlatformWeb

class ThingModelIngestionRuntimeTest {
    private val mapper = platformObjectMapper()
    private val runtime = ThingModelIngestionRuntime(mapper)
    private val catalog = DriverCatalog(emptyList(), emptyList(), runtime)
    private val validator = DriverConfigValidator(catalog, runtime)
    private val config = mapper.readTree(
        """
        {
          "recordsPath":"${'$'}.points[*]",
          "timestampPath":"${'$'}.timestamp",
          "timestampUnit":"SECONDS",
          "sourcePath":"${'$'}.address",
          "sourceNumberPattern":"\\D*(\\d+)",
          "ignoredSources":["quality"],
          "mappings":[
            {
              "indexMin":0,
              "indexMax":9,
              "sourceNodeKey":"meter-1",
              "identifierPrefix":"property-",
              "identifierWidth":2,
              "valuePath":"${'$'}.value"
            }
          ],
          "outbound":{
            "channelTemplate":"/{attributes.deviceKey}/command",
            "qos":1,
            "payloadTemplate":{
              "identifier":"{thingIdentifier}",
              "parameters":"{parameters}"
            }
          }
        }
        """.trimIndent(),
    )

    @Test
    fun `decodes thing model mapping without a driver`() = runBlocking {
        val events = catalog.decode(
            DriverDecodeRequest(
                channel = "/example/report",
                payload = """
                    {"timestamp":"1724428800","points":[
                      {"address":"point005","value":"12.5"},
                      {"address":"quality","value":"good"}
                    ]}
                """.trimIndent(),
                config = config,
            ),
        )

        assertEquals(1, events.size)
        assertEquals("meter-1", events.single().sourceNodeKey)
        assertEquals("property-05", events.single().thingIdentifier)
        assertEquals("12.5", events.single().value?.stringValue())
        assertEquals(1_724_428_800_000L, events.single().occurredAtEpochMillis)
    }

    @Test
    fun `encodes thing model command without a driver`() = runBlocking {
        val frame = catalog.encode(
            DriverEncodeRequest(
                sourceNodeKey = "meter-1",
                thingIdentifier = "switch",
                parameters = mapper.readTree("""{"enabled":true}"""),
                config = config,
                attributes = mapOf("deviceKey" to "example-1"),
            ),
        )

        assertEquals("/example-1/command", frame.channel)
        assertEquals("1", frame.attributes["qos"])
        val payload = mapper.readTree(frame.payload)
        assertEquals("switch", payload["identifier"].stringValue())
        assertTrue(payload["parameters"]["enabled"].booleanValue())
    }

    @Test
    fun `validates thing model mapping without a capability`() {
        val result = validator.validate(DriverConfigValidationRequest(config = config, binding = true))

        assertTrue(result.valid, result.errors.joinToString())
    }

    @Test
    fun `installs driverless ingestion validation route`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                ThingModelIngestionController(catalog, validator, runtime).install(this)
            }
        }

        val response = client.post("/iot/ingestion/config/validate") {
            header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
            setBody("""{"config":${mapper.writeValueAsString(config)},"binding":true}""")
        }
        val body = mapper.readTree(response.body<String>())

        assertEquals(0, body["code"].intValue())
        assertTrue(body["data"]["valid"].booleanValue())
    }
}
