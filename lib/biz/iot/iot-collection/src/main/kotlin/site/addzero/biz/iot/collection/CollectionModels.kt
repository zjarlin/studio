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
    /** 至少一个点位读到值就算本轮可用：现场网关会稳定丢某一块，不能把部分成功当整轮失败。 */
    val healthy: Int get() = readings.count { it.quality == "OK" }

    val successful: Boolean get() = error == null && healthy > 0

    val state: String get() = when {
        !successful -> "ERROR"
        healthy == readings.size -> "RUNNING"
        else -> "DEGRADED"
    }
}
