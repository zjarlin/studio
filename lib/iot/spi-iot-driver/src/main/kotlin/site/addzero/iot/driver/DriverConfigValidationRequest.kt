package site.addzero.iot.driver

import tools.jackson.databind.JsonNode

data class DriverConfigValidationRequest(
    val capabilityKey: String? = null,
    val config: JsonNode,
    val binding: Boolean = false,
)
