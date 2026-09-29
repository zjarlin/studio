package site.addzero.iot.model

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

class ThingDocumentsTest {
    private val core = """{
      "@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel",
      "id":"urn:example:meter:1","title":"电表",
      "properties":{"voltage":{"type":"number","minimum":0,"readOnly":true}}
    }"""

    @Test
    fun `instance export includes endpoints and explicit security and passes TD validation`() {
        val td = ThingDescriptions.create(ThingModels.parse(core), "urn:example:device:1", "电表一",
            listOf(ThingEndpoint(InteractionKind.PROPERTY, "voltage", "https://example.org/devices/1/voltage", listOf("readproperty"))),
            """{"api":{"scheme":"bearer"}}""", listOf("api"))
        assertEquals(ThingDocumentKind.DESCRIPTION, td.kind)
        assertTrue(td.document.contains("readproperty"))
        assertEquals(td, ThingModels.parse(td.document))
    }

    @Test
    fun `event export retains SSE content type and binding`() {
        val model = ThingModels.parse(core.replace("\"properties\":", "\"events\":{\"alarm\":{\"data\":{\"type\":\"number\"}}},\"properties\":"))
        val td = ThingDescriptions.create(model, "urn:example:device:1", "电表一", listOf(
            ThingEndpoint(InteractionKind.PROPERTY, "voltage", "https://example.org/voltage", listOf("readproperty")),
            ThingEndpoint(InteractionKind.EVENT, "alarm", "https://example.org/alarm", listOf("subscribeevent"), "text/event-stream", "sse"),
        ), """{"api":{"scheme":"bearer"}}""", listOf("api"))
        assertEquals(ThingDocumentKind.DESCRIPTION, ThingModels.parse(td.document).kind)
        assertTrue(td.document.contains("text/event-stream"))
        assertTrue(td.document.contains("sse"))
    }

    @Test
    fun `external template references are resolved only through supplied repository`() {
        val input = """{
          "@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"设备",
          "properties":{"inputVoltage":{"tm:ref":"urn:example:meter:1#/properties/voltage"}}
        }"""
        val model = ThingReferences.resolve(input) { if (it == "urn:example:meter:1") core else null }
        assertTrue(model.interactions.single().schema.contains("minimum"))
        assertThrows(IllegalArgumentException::class.java) { ThingReferences.resolve(input) { null } }
    }

    @Test
    fun `cyclic local model references fail deterministically`() {
        val input = """{
          "@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"设备",
          "properties":{"a":{"tm:ref":"#/properties/b"},"b":{"tm:ref":"#/properties/a"}}
        }"""
        assertThrows(IllegalArgumentException::class.java) { ThingReferences.resolve(input) { null } }
    }

    @Test
    fun `model extension preserves base properties and explicit overrides`() {
        val input = """{
          "@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"设备",
          "links":[{"rel":"tm:extends","href":"urn:example:meter:1"}],
          "properties":{"voltage":{"maximum":500},"temperature":{"type":"number"}}
        }"""
        val model = ThingReferences.resolve(input) { core }
        assertEquals(2, model.interactions.size)
        ThingModels.validateValue(model.interactions.first { it.key == "voltage" }.schema, 220)
        assertThrows(IllegalArgumentException::class.java) { ThingModels.validateValue(model.interactions.first { it.key == "voltage" }.schema, 600) }
    }
}
