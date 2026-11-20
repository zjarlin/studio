package site.addzero.biz.iot.alarm.notify

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import java.sql.Connection
import java.sql.Timestamp
import java.sql.Types
import java.time.Duration
import java.time.Instant

/**
 * 告警生命周期状态机（N4）。
 *
 * 状态：PENDING（持续 for 观察中）→ FIRING（已触发通知）→ ACKNOWLEDGED（人工确认）
 *      → RECOVERING（低于清除阈值观察中）→ RECOVERED（已恢复）。
 *
 * 去抖与回差：
 * - 进入告警需要条件持续满足 observeFor；
 * - 退出告警需要值回到 clear 侧并持续 clearFor，且 clear 阈值与触发阈值不同（回差），
 *   避免临界点反复进入/退出产生告警振荡。
 *
 * 本服务只维护 lifecycle_state 等字段；alarm_status（ACTIVE/RECOVERED）仍由规则引擎/SCADA
 * 现有写入路径维护，保证与既有查询和前端兼容。
 */
@Single
class AlarmLifecycleService(
    private val source: HikariDataSource,
) {
    /** 观测到一次条件命中，推进 PENDING → FIRING。返回是否首次进入 FIRING。 */
    fun observeBreach(
        alarmId: Long,
        observeFor: Duration,
        now: Instant = Instant.now(),
    ): Boolean = source.connection.use { connection ->
        val row = connection.prepareStatement(
            "SELECT lifecycle_state,firing_since FROM iot_fault_alarm WHERE id=?",
        ).use { statement ->
            statement.setLong(1, alarmId)
            statement.executeQuery().use { result ->
                if (result.next()) result.getString("lifecycle_state") to
                    result.getTimestamp("firing_since")?.toInstant()
                else null
            }
        } ?: return@use false

        val state = row.first
        val since = row.second
        if (state == "FIRING" || state == "ACKNOWLEDGED") return@use false

        if (since == null) {
            updateState(alarmId, "PENDING", now, setFiringSince = false, fromState = state, eventType = "DEBOUNCE")
            return@use false
        }
        if (Duration.between(since, now) >= observeFor) {
            updateState(alarmId, "FIRING", now, setFiringSince = true, fromState = state, eventType = "BREACH")
            return@use true
        }
        false
    }

    /** 人工确认：仅 FIRING 可确认，确认后停止重复提醒但保留状态。 */
    fun acknowledge(alarmId: Long, userId: Long, now: Instant = Instant.now()): Boolean =
        source.connection.use { connection ->
            val changed = connection.prepareStatement(
                "UPDATE iot_fault_alarm SET lifecycle_state='ACKNOWLEDGED',ack_by=?,ack_at=? " +
                    "WHERE id=? AND lifecycle_state='FIRING'",
            ).use { statement ->
                statement.setLong(1, userId)
                statement.setTimestamp(2, Timestamp.from(now))
                statement.setLong(3, alarmId)
                statement.executeUpdate() > 0
            }
            if (changed) {
                recordEvent(connection, alarmId, "ACK", "FIRING", "ACKNOWLEDGED", now, actorId = userId)
            }
            changed
        }

    /**
     * 观测到值回到清除侧：进入 RECOVERING，持续 clearFor 后转 RECOVERED。
     * 调用方负责用与触发阈值不同的清除阈值判断（回差），本服务只处理时间持续。
     */
    fun observeClear(
        alarmId: Long,
        clearFor: Duration,
        now: Instant = Instant.now(),
    ): Boolean = source.connection.use { connection ->
        val row = connection.prepareStatement(
            "SELECT lifecycle_state,clear_since FROM iot_fault_alarm WHERE id=?",
        ).use { statement ->
            statement.setLong(1, alarmId)
            statement.executeQuery().use { result ->
                if (result.next()) result.getString("lifecycle_state") to
                    result.getTimestamp("clear_since")?.toInstant()
                else null
            }
        } ?: return@use false

        if (row.first == "RECOVERED") return@use false
        val since = row.second
        if (since == null) {
            updateClearSince(alarmId, now, fromState = row.first)
            return@use false
        }
        if (Duration.between(since, now) >= clearFor) {
            val changed = connection.prepareStatement(
                "UPDATE iot_fault_alarm SET lifecycle_state='RECOVERED',alarm_status='RECOVERED',recover_time=? WHERE id=?",
            ).use { statement ->
                statement.setTimestamp(1, Timestamp.from(now))
                statement.setLong(2, alarmId)
                statement.executeUpdate() > 0
            }
            if (changed) {
                recordEvent(connection, alarmId, "RECOVER", row.first, "RECOVERED", now)
            }
            return@use changed
        }
        false
    }

    /** 值再次越界时清除观察计时（回差未稳定前回到异常侧）。 */
    fun resetClearWatch(alarmId: Long) = source.connection.use { connection ->
        connection.prepareStatement("UPDATE iot_fault_alarm SET clear_since=NULL WHERE id=?").use { statement ->
            statement.setLong(1, alarmId)
            statement.executeUpdate()
        }
        recordEvent(
            connection,
            alarmId,
            "CLEAR_RESET",
            "RECOVERING",
            "RECOVERING",
            Instant.now(),
            note = "回差未稳定，清除观察计时",
        )
    }

    /** 人工恢复：直接置 RECOVERED，供记录页在自动回差未触发时兜底。 */
    fun forceRecover(alarmId: Long, actorId: Long, now: Instant = Instant.now()): Boolean =
        source.connection.use { connection ->
            val from = connection.prepareStatement(
                "SELECT lifecycle_state FROM iot_fault_alarm WHERE id=?",
            ).use { statement ->
                statement.setLong(1, alarmId)
                statement.executeQuery().use { result ->
                    if (result.next()) result.getString("lifecycle_state") else null
                }
            } ?: return@use false
            if (from == "RECOVERED") return@use false
            val changed = connection.prepareStatement(
                "UPDATE iot_fault_alarm SET lifecycle_state='RECOVERED',alarm_status='RECOVERED',recover_time=? WHERE id=?",
            ).use { statement ->
                statement.setTimestamp(1, Timestamp.from(now))
                statement.setLong(2, alarmId)
                statement.executeUpdate() > 0
            }
            if (changed) {
                recordEvent(
                    connection,
                    alarmId,
                    "MANUAL_RECOVER",
                    from,
                    "RECOVERED",
                    now,
                    actorId = actorId,
                    note = "人工恢复",
                )
            }
            changed
        }

    /** 记录一次通知发送时间，供 repeat_interval 判断是否该重复提醒。 */
    fun markNotified(alarmId: Long, now: Instant = Instant.now()) = source.connection.use { connection ->
        connection.prepareStatement("UPDATE iot_fault_alarm SET last_notified_at=? WHERE id=?").use { statement ->
            statement.setTimestamp(1, Timestamp.from(now))
            statement.setLong(2, alarmId)
            statement.executeUpdate()
        }
    }

    /** 判断是否到达重复提醒时机（FIRING 且距上次通知已过间隔）。 */
    fun dueForRepeat(alarmId: Long, interval: Duration, now: Instant = Instant.now()): Boolean =
        source.connection.use { connection ->
            connection.prepareStatement(
                "SELECT lifecycle_state,last_notified_at FROM iot_fault_alarm WHERE id=?",
            ).use { statement ->
                statement.setLong(1, alarmId)
                statement.executeQuery().use { result ->
                    if (!result.next()) return@use false
                    if (result.getString("lifecycle_state") != "FIRING") return@use false
                    val last = result.getTimestamp("last_notified_at")?.toInstant() ?: return@use true
                    Duration.between(last, now) >= interval
                }
            }
        }

    private fun updateState(
        alarmId: Long,
        state: String,
        now: Instant,
        setFiringSince: Boolean,
        fromState: String? = null,
        eventType: String = "STATE_CHANGE",
    ) = source.connection.use { connection ->
        val sql = if (setFiringSince) {
            "UPDATE iot_fault_alarm SET lifecycle_state=?,firing_since=?,clear_since=NULL WHERE id=?"
        } else {
            "UPDATE iot_fault_alarm SET lifecycle_state=?,firing_since=? WHERE id=?"
        }
        val changed = connection.prepareStatement(sql).use { statement ->
            statement.setString(1, state)
            statement.setTimestamp(2, Timestamp.from(now))
            statement.setLong(3, alarmId)
            statement.executeUpdate() > 0
        }
        if (changed) recordEvent(connection, alarmId, eventType, fromState, state, now)
    }

    private fun updateClearSince(alarmId: Long, now: Instant, fromState: String? = null) =
        source.connection.use { connection ->
            val changed = connection.prepareStatement(
                "UPDATE iot_fault_alarm SET lifecycle_state='RECOVERING',clear_since=? WHERE id=?",
            ).use { statement ->
                statement.setTimestamp(1, Timestamp.from(now))
                statement.setLong(2, alarmId)
                statement.executeUpdate() > 0
            }
            if (changed) recordEvent(connection, alarmId, "CLEAR_WATCH", fromState, "RECOVERING", now)
        }

    /** 写一条状态转换事件；租户从告警自身读取，避免轨迹串到别的租户。 */
    private fun recordEvent(
        connection: Connection,
        alarmId: Long,
        eventType: String,
        fromState: String?,
        toState: String,
        occurredAt: Instant,
        actorId: Long? = null,
        note: String? = null,
    ) {
        val tenant = connection.prepareStatement("SELECT tenant_id FROM iot_fault_alarm WHERE id=?").use { statement ->
            statement.setLong(1, alarmId)
            statement.executeQuery().use { result ->
                if (result.next()) result.getLong("tenant_id").takeIf { !result.wasNull() } else null
            }
        }
        connection.prepareStatement(
            "INSERT INTO iot_alarm_lifecycle_event(tenant_id,alarm_id,event_type,from_state,to_state,actor_id,note,occurred_at) " +
                "VALUES(?,?,?,?,?,?,?,?)",
        ).use { statement ->
            if (tenant == null) statement.setNull(1, Types.BIGINT) else statement.setLong(1, tenant)
            statement.setLong(2, alarmId)
            statement.setString(3, eventType)
            statement.setString(4, fromState)
            statement.setString(5, toState)
            if (actorId == null) statement.setNull(6, Types.BIGINT) else statement.setLong(6, actorId)
            if (note == null) statement.setNull(7, Types.VARCHAR) else statement.setString(7, note.take(500))
            statement.setTimestamp(8, Timestamp.from(occurredAt))
            statement.executeUpdate()
        }
    }
}
