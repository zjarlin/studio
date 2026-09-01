package site.addzero.iot.driver

import tools.jackson.databind.JsonNode

data class DriverCapabilityDescriptor(
    val capabilityKey: String,
    val displayName: String,
    val vendor: String,
    val version: String,
    val transport: DriverTransport,
    val operations: Set<DriverOperation>,
    val configSchema: JsonNode,
    val bindingSchema: JsonNode,
    val defaultConfig: JsonNode? = null,
)
