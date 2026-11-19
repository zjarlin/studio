package site.addzero.biz.iot.stats

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.bucketStartSql
import java.sql.PreparedStatement
import java.sql.Timestamp
import java.time.Instant
import java.time.ZoneOffset

/**
 * 仪表盘「消息数」的手写数据源，读聚合遥测表而不是旧设备数据表。
 *
 * 口径定义：一条遥测样本记录算一条消息（坏质量样本也计数，因为采集/上报动作确实发生了）。
 * 时间一律按 UTC 瞬时传入，sampled_at 是接收时间，与采集/上报写入端一致；
 * 分桶表达式由装配库的方言层提供，PG 与 SQLite 得到相同的毫秒桶边界。
 */
@Single
class AggregateMessageStatsSource(private val dataSource: HikariDataSource) {
    fun count(start: Instant, end: Instant): Long = dataSource.connection.use { connection ->
        connection.prepareStatement(
            """
            SELECT count(*) FROM iot_aggregate_telemetry
            WHERE sampled_at >= ? AND sampled_at < ?
            """.trimIndent(),
        ).use { statement ->
            statement.bindTime(1, start)
            statement.bindTime(2, end)
            statement.executeQuery().use { result -> if (result.next()) result.getLong(1) else 0L }
        }
    }

    fun trend(start: Instant, end: Instant, bucket: String): List<MessageBucket> = dataSource.connection.use { connection ->
        val sql = """
            SELECT ${connection.bucketStartSql("sampled_at", bucket)} AS bucket_time,
                   count(*) AS message_count
            FROM iot_aggregate_telemetry
            WHERE sampled_at >= ? AND sampled_at < ?
            GROUP BY 1 ORDER BY 1
        """.trimIndent()
        connection.prepareStatement(sql).use { statement ->
            statement.bindTime(1, start)
            statement.bindTime(2, end)
            statement.executeQuery().use { result ->
                buildList {
                    while (result.next()) {
                        add(MessageBucket(Instant.ofEpochMilli(result.getLong("bucket_time")), result.getLong("message_count")))
                    }
                }
            }
        }
    }
}

data class MessageBucket(val start: Instant, val count: Long)

private fun PreparedStatement.bindTime(index: Int, time: Instant) {
    if (connection.metaData.databaseProductName == "SQLite") {
        setTimestamp(index, Timestamp.from(time))
    } else {
        setObject(index, time.atOffset(ZoneOffset.UTC))
    }
}
