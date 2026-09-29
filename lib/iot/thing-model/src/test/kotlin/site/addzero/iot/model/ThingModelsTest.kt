package site.addzero.iot.model

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

class ThingModelsTest {
    private val template = """{
        "@context":"https://www.w3.org/2022/wot/td/v1.1", "@type":"tm:ThingModel", "title":"电表",
        "properties":{"voltage":{"type":"number","minimum":0,"unit":"V","readOnly":true}},
        "actions":{"reset":{"input":{"type":"boolean"}}},
        "events":{"overload":{"data":{"type":"number"}}},
        "example:vendor":{"retain":true}
    }"""

    @Test
    fun `standard model retains extensions and separates interaction types`() {
        val model = ThingModels.parse(template)
        assertEquals(ThingDocumentKind.MODEL, model.kind)
        assertTrue(model.document.contains("example:vendor"))
        assertEquals(model, ThingModels.parse(model.document))
        val effective = ThingModels.compose(model, emptyList())
        assertEquals("voltage", effective.properties.single().key)
        assertTrue(effective.properties.single().readable)
        assertFalse(effective.properties.single().writable)
        assertEquals("reset", effective.actions.single().key)
        assertEquals("overload", effective.events.single().key)
    }

    @Test
    fun `two meters retain independent property identities`() {
        val model = ThingModels.parse(template)
        val components = listOf(ThingComponent("meter", "main", model), ThingComponent("meter", "aux", model))
        assertEquals(listOf("meter.main.voltage", "meter.aux.voltage"), ThingModels.compose(null, components).properties.map { it.key })
        assertThrows(IllegalArgumentException::class.java) { ThingModels.compose(null, components + components.first()) }
    }

    @Test
    fun `official schema rejects invalid property types`() {
        assertThrows(IllegalArgumentException::class.java) { ThingModels.parse(template.replace("\"number\"", "\"unsupportedType\"")) }
    }

    @Test
    fun `runtime value validation enforces standard constraints`() {
        val voltage = ThingModels.parse(template).interactions.first()
        ThingModels.validateValue(voltage.schema, 220.5)
        assertThrows(IllegalArgumentException::class.java) { ThingModels.validateValue(voltage.schema, -1) }
        assertThrows(IllegalArgumentException::class.java) { ThingModels.validateValue(voltage.schema, "220V") }
    }

    @Test
    fun `description requires actual endpoint and security metadata`() {
        assertThrows(IllegalArgumentException::class.java) { ThingModels.parse(template.replace("\"@type\":\"tm:ThingModel\",", "")) }
    }
}
