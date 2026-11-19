package site.addzero.starter.alert

import com.zaxxer.hikari.HikariDataSource
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import site.addzero.biz.iot.alarm.IotAlarmEvent

/**
 * 跨节点告警事件的可靠来源。
 *
 * 事件在业务告警写库之后落到本表，WebSocket 以自增 id 为游标补发，
 * 即使发布事件时客户端不在线、或连在另一个副本上也不会丢。
 * outbox 写入失败不能反过来打断已经完成的业务事务，因此这里吞掉异常并返回 null。
 */
@Single
class AlarmOutboxStore(private val dataSource: HikariDataSource) {
    private val logger = LoggerFactory.getLogger(javaClass)

    /** 返回 outbox 自增 id；失败返回 null，退化为仅本进程可见的实时事件。 */
    fun append(event: IotAlarmEvent): Long? = runCatching {
        val payload = Json.encodeToString(JsonObject.serializer(), IotAlarmFrames.eventBody(event))
        dataSource.connection.use { connection ->
            val parameter = if (connection.metaData.databaseProductName == "SQLite") "?" else "?::jsonb"
            connection.prepareStatement(
                "INSERT INTO iot_alarm_event_outbox(tenant_id,event_type,payload) VALUES(?,?,$parameter) RETURNING id",
            ).use { statement ->
                statement.setObject(1, event.tenantId)
                statement.setString(2, event.eventType)
                statement.setString(3, payload)
                statement.executeQuery().use { result -> if (result.next()) result.getLong(1) else null }
            }
        }
    }.onFailure { logger.warn("告警事件 outbox 写入失败，仅做本节点实时推送", it) }.getOrNull()

    /** 按游标补发；tenantId 为 null 时不做租户过滤（服务端内部消费场景）。 */
    fun since(afterId: Long, tenantId: Long?, limit: Int = 200): List<AlarmOutboxEntry> =
        dataSource.connection.use { connection ->
            connection.prepareStatement(
                """
                SELECT id, payload FROM iot_alarm_event_outbox
                WHERE id > ? AND (CAST(? AS BIGINT) IS NULL OR tenant_id = CAST(? AS BIGINT))
                ORDER BY id LIMIT ?
                """.trimIndent(),
            ).use { statement ->
                statement.setLong(1, afterId)
                statement.setObject(2, tenantId)
                statement.setObject(3, tenantId)
                statement.setInt(4, limit)
                statement.executeQuery().use { result ->
                    buildList {
                        while (result.next()) add(AlarmOutboxEntry(result.getLong("id"), result.getString("payload")))
                    }
                }
            }
        }
}

data class AlarmOutboxEntry(val id: Long, val payload: String)
