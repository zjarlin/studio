package site.addzero.iot.driver

import tools.jackson.databind.JsonNode

data class DriverDecodeRequest(
    val capabilityKey: String? = null,
    val channel: String,
    val payload: String,
    val payloadEncoding: PayloadEncoding = PayloadEncoding.TEXT,
    val config: JsonNode,
    val attributes: Map<String, String> = emptyMap(),
)
