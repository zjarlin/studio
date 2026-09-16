package site.addzero.biz.iot.driver
import site.addzero.iot.driver.*

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import site.addzero.biz.iot.ingestion.ThingModelIngestionRuntime
import site.addzero.platform.web.platformObjectMapper

class DriverConfigValidatorTest {
    private val mapper = platformObjectMapper()
    private val capability = DriverCapabilityDescriptor(
        capabilityKey = "EXAMPLE",
        displayName = "Example",
        vendor = "Example",
        version = "1",
        transport = DriverTransport.MQTT,
        operations = setOf(DriverOperation.DECODE),
        configSchema = mapper.readTree(
            """{"type":"object","required":["host"],"properties":{"host":{"type":"string"}}}""",
        ),
        bindingSchema = mapper.readTree("""{"type":"object"}"""),
    )
    private val ingestionRuntime = ThingModelIngestionRuntime(mapper)
    private val catalog = DriverCatalog(listOf(ExampleDriver(capability)), emptyList(), ingestionRuntime)
    private val validator = DriverConfigValidator(catalog, ingestionRuntime)

    @Test
    fun `simulator configurations use the same binding validation entrypoint`() {
        val valid = validator.validate(DriverConfigValidationRequest(config = mapper.readTree("""{"transport":"SIMULATOR","protocol":"modbus-tcp","points":[]}""")))
        val invalid = validator.validate(DriverConfigValidationRequest(config = mapper.readTree("""{"transport":"UNKNOWN"}""")))
        assertTrue(valid.valid, valid.errors.joinToString())
        assertFalse(invalid.valid)
    }

    @Test
    fun `validates required fields from capability schema`() {
        val invalid = validator.validate(
            DriverConfigValidationRequest("EXAMPLE", mapper.readTree("{}")),
        )
        val valid = validator.validate(
            DriverConfigValidationRequest("EXAMPLE", mapper.readTree("""{"host":"localhost"}""")),
        )

        assertFalse(invalid.valid)
        assertEquals(listOf("配置.host 不能为空"), invalid.errors)
        assertTrue(valid.valid)
    }

    @Test
    fun `does not require a capability for thing model ingestion`() {
        val result = validator.validate(
            DriverConfigValidationRequest(
                config = mapper.readTree(
                    """
                    {
                      "recordsPath":"${'$'}.records[*]",
                      "sourcePath":"${'$'}.address",
                      "sourceNumberPattern":"\\d+",
                      "mappings":[]
                    }
                    """.trimIndent(),
                ),
                binding = true,
            ),
        )

        assertTrue(result.valid, result.errors.joinToString())
    }
}

private class ExampleDriver(
    override val capabilities: List<DriverCapabilityDescriptor>,
) : IotCodecSpi {
    constructor(capability: DriverCapabilityDescriptor) : this(listOf(capability))

    override suspend fun decode(
        frame: InboundFrame,
        config: tools.jackson.databind.JsonNode,
    ): List<IotEventEnvelope> = emptyList()

    override suspend fun encode(
        command: ThingServiceCommand,
        config: tools.jackson.databind.JsonNode,
    ): OutboundFrame = error("not used")
}
