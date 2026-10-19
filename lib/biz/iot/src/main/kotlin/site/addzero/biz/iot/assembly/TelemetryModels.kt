package site.addzero.biz.iot.assembly

import java.time.Instant
import site.addzero.iot.runtime.PropertySample

internal data class ActiveAssembly(val owner: AssemblyOwner, val nodeId: Long, val revision: String, val tenantId: Long?)
internal data class ConnectionCheckpoint(val id: String, val nextPollAt: Instant, val failures: Int)
data class ObservationSample(val id: String, val sampledAt: Instant, val sample: PropertySample)
data class ConnectionStatus(val connectionId: String, val state: String, val lastAttemptAt: Instant?, val lastSuccessAt: Instant?, val error: String?)
data class ObservedEvent(val id: String, val key: String, val source: String, val sourceTime: Instant?, val receivedAt: Instant, val data: Any?)

data class ObservationPage(val list: List<ObservationSample>, val total: Long)

/** 一段时间窗内单个点位的统计值；空值或非数值不参与计算。 */
data class PropertyStatistics(
    val key: String,
    val count: Long,
    val min: Double?,
    val max: Double?,
    val average: Double?,
    val firstAt: Instant?,
    val lastAt: Instant?,
)

/** 按固定时间桶分组后的统计值；bucketAt 为桶起点（UTC 毫秒）。 */
data class BucketStatistics(
    val key: String,
    val bucketAt: Long,
    val count: Long,
    val min: Double?,
    val max: Double?,
    val average: Double?,
)
