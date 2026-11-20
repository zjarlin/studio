package site.addzero.biz.iot.alarm.report

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import java.sql.Connection
import java.time.Instant

/** 一次状态转换，供告警记录页展示状态机轨迹。 */
data class LifecycleEventView(
    val id: Long,
    val eventType: String,
    val fromState: String?,
    val toState: String,
    val actorId: Long?,
    val note: String?,
    val occurredAt: Instant?,
)

/** 一条通知投递回执；event_id 就是告警 id（由 IotAlarmBroadcaster 写入）。 */
data class DeliveryReceiptView(
    val id: Long,
    val eventId: String,
    val channel: Int,
    val recipient: String?,
    val state: String,
    val attempts: Int,
    val sentAt: Instant?,
    val error: String?,
    val createdAt: Instant?,
)

/** 告警记录页的详情：生命周期当前状态 + 转换轨迹 + 投递回执。 */
data class AlarmLifecycleDetail(
    val alarmId: Long,
    val lifecycleState: String?,
    val firingSince: Instant?,
    val clearSince: Instant?,
    val ackBy: Long?,
    val ackAt: Instant?,
    val lastNotifiedAt: Instant?,
    val recoverTime: Instant?,
    val events: List<LifecycleEventView>,
    val deliveries: List<DeliveryReceiptView>,
)

/**
 * 告警生命周期查询（N8 补齐）。
 *
 * 与 AlarmRecordQueries 同范式：手写 JDBC + 租户隔离 + 在结果集打开时读成快照，
 * 不把 ResultSet 引用带出 use 块。
 */
@Single
class AlarmLifecycleQueries(
    private val source: HikariDataSource,
    private val context: CallContextProvider,
) {
    fun detail(alarmId: Long): AlarmLifecycleDetail = source.connection.use { connection ->
        val tenant = context.current.visitTenantId
        var headSql =
            "SELECT lifecycle_state,firing_since,clear_since,ack_by,ack_at,last_notified_at,recover_time " +
                "FROM iot_fault_alarm WHERE id=?"
        val headValues = mutableListOf<Any?>(alarmId)
        if (tenant != null) {
            headSql += " AND (tenant_id IS NULL OR tenant_id=?)"
            headValues.add(tenant)
        }
        val head = connection.query(headSql, headValues) { row ->
            AlarmLifecycleDetail(
                alarmId = alarmId,
                lifecycleState = row.getString("lifecycle_state"),
                firingSince = row.getTimestamp("firing_since")?.toInstant(),
                clearSince = row.getTimestamp("clear_since")?.toInstant(),
                ackBy = row.getLong("ack_by").takeIf { !row.wasNull() },
                ackAt = row.getTimestamp("ack_at")?.toInstant(),
                lastNotifiedAt = row.getTimestamp("last_notified_at")?.toInstant(),
                recoverTime = row.getTimestamp("recover_time")?.toInstant(),
                events = emptyList(),
                deliveries = emptyList(),
            )
        }.firstOrNull() ?: AlarmLifecycleDetail(alarmId, null, null, null, null, null, null, null, emptyList(), emptyList())

        val events = connection.query(
            "SELECT id,event_type,from_state,to_state,actor_id,note,occurred_at " +
                "FROM iot_alarm_lifecycle_event WHERE alarm_id=? ORDER BY occurred_at,id",
            listOf(alarmId),
        ) { row ->
            LifecycleEventView(
                id = row.getLong("id"),
                eventType = row.getString("event_type"),
                fromState = row.getString("from_state"),
                toState = row.getString("to_state"),
                actorId = row.getLong("actor_id").takeIf { !row.wasNull() },
                note = row.getString("note"),
                occurredAt = row.getTimestamp("occurred_at")?.toInstant(),
            )
        }

        val deliveries = connection.query(
            "SELECT id,event_id,channel,recipient,state,attempts,sent_at,error,created_at " +
                "FROM iot_notify_delivery WHERE event_id=? ORDER BY created_at DESC,id DESC",
            listOf(alarmId.toString()),
        ) { row ->
            DeliveryReceiptView(
                id = row.getLong("id"),
                eventId = row.getString("event_id"),
                channel = row.getInt("channel"),
                recipient = row.getString("recipient"),
                state = row.getString("state"),
                attempts = row.getInt("attempts"),
                sentAt = row.getTimestamp("sent_at")?.toInstant(),
                error = row.getString("error"),
                createdAt = row.getTimestamp("created_at")?.toInstant(),
            )
        }

        head.copy(events = events, deliveries = deliveries)
    }

    private fun <T> Connection.query(sql: String, values: List<Any?>, map: (java.sql.ResultSet) -> T): List<T> =
        prepareStatement(sql).use { statement ->
            var index = 1
            for (value in values) statement.setObject(index++, value)
            statement.executeQuery().use { result -> buildList { while (result.next()) add(map(result)) } }
        }
}
