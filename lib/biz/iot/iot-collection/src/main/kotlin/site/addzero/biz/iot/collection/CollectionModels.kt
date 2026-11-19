package site.addzero.biz.iot.collection

import tools.jackson.databind.JsonNode
import java.sql.ResultSet
import java.time.Instant
import java.time.OffsetDateTime

/** 采集配置状态；由 [CollectionQueryService] 从绑定与状态表组合得出。 */
data class CollectionStatus(
    val bindingId: Long,
    val state: String,
    val lastAttemptAt: Instant? = null,
    val lastSuccessAt: Instant? = null,
    val nextPollAt: Instant? = null,
    val consecutiveFailures: Int = 0,
    val error: String? = null,
)

/** 旧采集历史查询模型；写入端已改为装配聚合表，这里只服务历史审计查询。 */
data class TelemetrySample(
    val sampledAt: Instant,
    val identifier: String,
    val value: JsonNode?,
    val rawValue: JsonNode?,
    val quality: String,
    val error: String?,
)

/** PG 返回 timestamptz，SQLite 驱动返回时间戳；统一收敛为 Instant。 */
internal fun ResultSet.instant(column: String): Instant? =
    getObject(column, OffsetDateTime::class.java)?.toInstant()
