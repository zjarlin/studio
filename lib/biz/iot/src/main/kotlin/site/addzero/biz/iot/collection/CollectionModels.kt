package site.addzero.biz.iot.collection

import site.addzero.iot.polling.PointReading
import tools.jackson.databind.JsonNode
import java.time.Instant

internal data class CollectionBinding(
    val id: Long,
    val deviceId: Long,
    val tenantId: Long?,
    val configuration: JsonNode,
    val failures: Int,
)

data class CollectionStatus(
    val bindingId: Long,
    val state: String,
    val lastAttemptAt: Instant? = null,
    val lastSuccessAt: Instant? = null,
    val nextPollAt: Instant? = null,
    val consecutiveFailures: Int = 0,
    val error: String? = null,
)

data class TelemetrySample(
    val sampledAt: Instant,
    val identifier: String,
    val value: JsonNode?,
    val rawValue: JsonNode?,
    val quality: String,
    val error: String?,
)

internal data class CollectionBatch(
    val sampledAt: Instant,
    val readings: List<PointReading>,
    val nextPollAt: Instant,
    val error: String? = null,
) {
    val successful: Boolean get() = error == null && readings.isNotEmpty() && readings.all { it.quality == "OK" }
}
