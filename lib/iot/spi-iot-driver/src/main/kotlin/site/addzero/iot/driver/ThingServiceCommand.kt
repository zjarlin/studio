package site.addzero.iot.driver

import tools.jackson.databind.JsonNode

data class ThingServiceCommand(
    val capabilityKey: String? = null,
    val sourceNodeKey: String?,
    val thingIdentifier: String,
    val parameters: JsonNode,
    val attributes: Map<String, String> = emptyMap(),
)
