package site.addzero.biz.iot.assembly

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import java.time.Instant
import java.time.YearMonth
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit

/**
 * 聚合遥测与告警 outbox 的保留期清理。
 *
 * PostgreSQL 按月分区：整月过期时直接 DROP 分区，避免 BigInt 计数与 VACUUM 压力；
 * 边界月份保留整月，宁可多留一个月也不误删仍被查询命中的数据。
 * SQLite 无分区，按主键范围分批删除，每批独立连接，避免长事务阻塞采集写入。
 */
@Single
class AggregateRetentionService(private val dataSource: HikariDataSource) {
    private val logger = LoggerFactory.getLogger(javaClass)

    /** 返回清理掉的记录/分区数；异常向上抛，由调度器记录并下一轮重试。 */
    fun prune(retentionDays: Long, now: Instant = Instant.now()): Int {
        require(retentionDays in 1..3650) { "保留天数须在 1 到 3650 之间" }
        val cutoff = now.minus(retentionDays, ChronoUnit.DAYS)
        val cutoffMonth = YearMonth.from(cutoff.atOffset(ZoneOffset.UTC))
        return if (dataSource.connection.use { it.sqlite }) {
            pruneSqlite(cutoff)
        } else {
            prunePostgres(cutoff, cutoffMonth)
        }
    }

    private fun prunePostgres(cutoff: Instant, cutoffMonth: YearMonth): Int {
        val partitions = dataSource.connection.use { connection ->
            connection.rows(
                """SELECT c.relname AS name FROM pg_inherits i
                   JOIN pg_class c ON c.oid = i.inhrelid
                   WHERE i.inhparent = 'iot_aggregate_telemetry'::regclass
                   ORDER BY c.relname""",
            ) { it.getString("name") }
        }
        var dropped = 0
        partitions.forEach { name ->
            val month = PARTITION_MONTH.matchEntire(name)?.groupValues?.get(1)?.let { runCatching { YearMonth.parse(it) }.getOrNull() }
            if (month == null || month >= cutoffMonth) return@forEach
            // 分区名来自 pg_catalog 且已匹配严格格式；仍加引号避免任何注入可能。
            dataSource.connection.use { connection ->
                connection.prepareStatement("DROP TABLE IF EXISTS \"${name}\"").use { it.execute() }
            }
            dropped++
        }
        // outbox 无分区，按 id 游标分批，避免一次大事务。
        var removed = 0
        while (true) {
            val batch = dataSource.connection.use { connection ->
                connection.execute(
                    """DELETE FROM iot_alarm_event_outbox WHERE id IN (
                           SELECT id FROM iot_alarm_event_outbox ORDER BY id LIMIT 1000
                       ) AND created_at < ?""",
                    cutoff.atOffset(ZoneOffset.UTC),
                )
            }
            removed += batch
            if (batch == 0) break
        }
        logger.info("聚合遥测清理完成：丢弃分区 {} 个，清理告警事件 {} 条", dropped, removed)
        return dropped + removed
    }

    private fun pruneSqlite(cutoff: Instant): Int {
        var removed = 0
        while (true) {
            val batch = dataSource.connection.use { connection ->
                connection.execute(
                    """DELETE FROM iot_aggregate_telemetry WHERE rowid IN (
                           SELECT rowid FROM iot_aggregate_telemetry WHERE sampled_at < ? LIMIT 1000
                       )""",
                    cutoff.atOffset(ZoneOffset.UTC),
                )
            }
            removed += batch
            if (batch == 0) break
        }
        while (true) {
            val batch = dataSource.connection.use { connection ->
                connection.execute(
                    """DELETE FROM iot_alarm_event_outbox WHERE id IN (
                           SELECT id FROM iot_alarm_event_outbox WHERE created_at < ? LIMIT 1000
                       )""",
                    cutoff.atOffset(ZoneOffset.UTC),
                )
            }
            removed += batch
            if (batch == 0) break
        }
        logger.info("聚合遥测清理完成：删除 {} 条记录", removed)
        return removed
    }

    private companion object {
        val PARTITION_MONTH = Regex("^iot_aggregate_telemetry_(\\d{6})$")
    }
}
