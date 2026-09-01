package site.addzero.iot.driver

import tools.jackson.databind.JsonNode

data class IotEventEnvelope(
    val eventType: IotEventType,
    val sourceNodeKey: String?,
    val thingIdentifier: String?,
    val value: JsonNode?,
    val occurredAtEpochMillis: Long,
    val attributes: Map<String, String> = emptyMap(),
)
