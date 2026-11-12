package site.addzero.biz.iot.alarm.report

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import java.sql.Connection
import java.sql.PreparedStatement
import java.time.Duration
import java.time.Instant

/** 单个时间桶内的告警条数。 */
data class AlarmCountBucket(val bucketAt: Long, val count: Long)

/** 告警统计结果：总条数、累计时长与告警尖峰。 */
data class AlarmReport(
    val total: Long,
    val durationMillis: Long,
    val peakBucketAt: Long?,
    val peakCount: Long,
    val buckets: List<AlarmCountBucket>,
)

/** 按位号（metric）分组的告警统计：白皮书要求定位到具体位号。 */
data class MetricAlarmReport(
    val metricCode: String,
    val metricName: String?,
    val total: Long,
    val durationMillis: Long,
    val peakBucketAt: Long?,
    val peakCount: Long,
)

/** 可选的告警过滤条件：设备、级别、类型；均为并集语义（为空表示不过滤）。 */
data class AlarmFilter(
    val deviceId: Long? = null,
    val levels: List<String> = emptyList(),
    val types: List<String> = emptyList(),
    /** 点名关键字：同时匹配位号编码与位号名称（白皮书「点名…过滤条件」）。 */
    val metric: String? = null,
    /** 目录（设备分类）编号：白皮书「目录…过滤条件」，命中归属该分类的设备。 */
    val categoryId: Long? = null,
)

/**
 * 告警统计：白皮书 §5.7.1「告警统计」要求自动给出位号的告警时长、告警尖峰及尖峰时刻。
 * 时长按每条告警的告警时刻到恢复时刻累计（未恢复按窗口末端截断，整体再按窗口裁剪）；
 * 尖峰指条数最多的固定时间桶。时间戳统一由 JDBC 读出后在内存聚合，因此不依赖方言差异，
 * 查询按租户隔离，并支持按设备/级别/类型过滤。
 */
@Single
class AlarmStatisticsQueries(
    private val source: HikariDataSource,
    private val context: CallContextProvider,
) {
    fun summary(from: Instant, to: Instant, bucketMillis: Long, filter: AlarmFilter = AlarmFilter()): AlarmReport {
        val rows = aggregate(from, to, bucketMillis, filter)
        val buckets = bucketize(rows, from, bucketMillis)
        val peak = buckets.maxWithOrNull(compareBy({ it.count }, { -it.bucketAt }))
        return AlarmReport(
            total = rows.size.toLong(),
            durationMillis = rows.sumOf { it.durationMillis },
            peakBucketAt = peak?.bucketAt,
            peakCount = peak?.count ?: 0L,
            buckets = buckets,
        )
    }

    /** 按位号分组统计，按累计时长倒序，便于快速定位告警最集中的位号。 */
    fun byMetric(from: Instant, to: Instant, bucketMillis: Long, filter: AlarmFilter = AlarmFilter()): List<MetricAlarmReport> {
        val rows = aggregate(from, to, bucketMillis, filter)
        return rows.groupBy { it.metricCode }
            .map { (metric, group) ->
                val buckets = bucketize(group, from, bucketMillis)
                val peak = buckets.maxWithOrNull(compareBy({ it.count }, { -it.bucketAt }))
                MetricAlarmReport(
                    metricCode = metric,
                    metricName = group.firstNotNullOfOrNull { it.metricName },
                    total = group.size.toLong(),
                    durationMillis = group.sumOf { it.durationMillis },
                    peakBucketAt = peak?.bucketAt,
                    peakCount = peak?.count ?: 0L,
                )
            }
            .sortedWith(compareByDescending<MetricAlarmReport> { it.durationMillis }.thenBy { it.metricCode })
    }

    // 单次读取即完成窗口裁剪与时长计算。
    private fun aggregate(from: Instant, to: Instant, bucketMillis: Long, filter: AlarmFilter): List<AlarmRow> {
        require(from < to && Duration.between(from, to) <= Duration.ofDays(31)) { "查询范围须大于零且不超过 31 天" }
        require(bucketMillis in 60_000..Duration.ofDays(1).toMillis()) { "统计桶宽须在 1 分钟至 24 小时之间" }
        val tenant = context.current.visitTenantId

        val sql = StringBuilder(
            "SELECT alarm_time,recover_time,metric_code,metric_name FROM iot_fault_alarm " +
                "WHERE deleted=0 AND alarm_time<? AND (recover_time IS NULL OR recover_time>?)",
        )
        // 参数按 SQL 出现顺序扁平展开；IN 列表逐项展开为占位符。
        val values = mutableListOf<Any?>(java.sql.Timestamp.from(to), java.sql.Timestamp.from(from))
        if (tenant != null) {
            sql.append(" AND tenant_id=?")
            values.add(tenant)
        }
        filter.deviceId?.let { sql.append(" AND device_id=?"); values.add(it) }
        if (filter.levels.isNotEmpty()) {
            sql.append(" AND alarm_level IN (").append(filter.levels.joinToString(",") { "?" }).append(")")
            values.addAll(filter.levels)
        }
        if (filter.types.isNotEmpty()) {
            sql.append(" AND alarm_type IN (").append(filter.types.joinToString(",") { "?" }).append(")")
            values.addAll(filter.types)
        }
        filter.metric?.takeIf(String::isNotBlank)?.let { keyword ->
            sql.append(" AND (metric_code LIKE ? OR metric_name LIKE ?)")
            val like = "%$keyword%"
            values.add(like); values.add(like)
        }
        filter.categoryId?.let { category ->
            sql.append(" AND device_id IN (SELECT device_id FROM device_category_mapping WHERE iot_device_category_do_id=?)")
            values.add(category)
        }

        val raw = source.connection.use { connection -> read(connection, sql.toString(), values) }
        return raw.mapNotNull { row ->
            val start = row.alarm ?: return@mapNotNull null
            if (start < from || start >= to) return@mapNotNull null
            val end = (row.recover ?: to).let { if (it > to) to else it }
            val duration = if (end > start) Duration.between(start, end).toMillis() else 0L
            AlarmRow(start.toEpochMilli(), duration, row.metric.ifBlank { "(未指定位号)" }, row.metricName)
        }
    }

    private fun bucketize(rows: List<AlarmRow>, from: Instant, bucketMillis: Long): List<AlarmCountBucket> {
        val startMillis = from.toEpochMilli()
        val counts = LinkedHashMap<Long, Long>()
        for (row in rows) {
            val bucket = ((row.startMillis - startMillis) / bucketMillis) * bucketMillis + startMillis
            counts[bucket] = (counts[bucket] ?: 0L) + 1
        }
        return counts.entries.sortedBy { it.key }.map { AlarmCountBucket(it.key, it.value) }
    }

    private fun read(connection: Connection, sql: String, values: List<Any?>): List<RawAlarmRow> =
        connection.prepareStatement(sql).use { statement ->
            bind(statement, values)
            statement.executeQuery().use { result ->
                buildList {
                    while (result.next()) {
                        add(
                            RawAlarmRow(
                                result.getTimestamp("alarm_time")?.toInstant(),
                                result.getTimestamp("recover_time")?.toInstant(),
                                result.getString("metric_code").orEmpty(),
                                result.getString("metric_name"),
                            ),
                        )
                    }
                }
            }
        }

    private fun bind(statement: PreparedStatement, values: List<Any?>) {
        var index = 1
        for (value in values) {
            if (value is List<*>) {
                for (element in value) statement.setObject(index++, element)
            } else {
                statement.setObject(index++, value)
            }
        }
    }

    private data class AlarmRow(val startMillis: Long, val durationMillis: Long, val metricCode: String, val metricName: String?)
    private data class RawAlarmRow(val alarm: Instant?, val recover: Instant?, val metric: String, val metricName: String?)
}
