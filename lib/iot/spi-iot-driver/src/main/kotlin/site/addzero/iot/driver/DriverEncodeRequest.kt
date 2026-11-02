package site.addzero.iot.driver

import tools.jackson.databind.JsonNode

data class DriverEncodeRequest(
    val capabilityKey: String? = null,
    val sourceNodeKey: String? = null,
    val thingIdentifier: String,
    val parameters: JsonNode,
    val config: JsonNode,
    val attributes: Map<String, String> = emptyMap(),
)
