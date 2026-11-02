package site.addzero.iot.driver

import tools.jackson.databind.JsonNode

data class DriverHealthCheckRequest(
    val capabilityKey: String,
    val config: JsonNode,
)
