package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.iot.runtime.PropertySample
import site.addzero.iot.runtime.ThingEvent
import java.sql.Connection
import java.sql.ResultSet
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset

@Single
class TelemetryStore(private val database: AssemblyDatabase) {
    /**
     * 历史压缩缓冲：线性拟合必须看到后续点才能判断中间点可否丢弃，
     * 因此按变量保留一段待定点，而不是采一个写一个（白皮书 §5.2.5）。
     */
    private val historyBuffer = HistoryCompressionBuffer<PropertySample>(
        timestamp = { it.sourceTimeMillis ?: System.currentTimeMillis() },
        value = { (it.value as? Number)?.toDouble() },
    )

    /** 按变量的历史保存精度压缩本批采样；未设精度或非数值的点原样保留。 */
    private fun compressHistory(view: AssemblyView, samples: List<PropertySample>): List<PropertySample> {
        val precision = view.configuration.properties.associate { it.key to it.historyPrecision }
        // key 带视图前缀：单实例缓冲被多个采集任务共用，不能让同名点位跨设备串味。
        return samples.flatMap { sample ->
            historyBuffer.accept("${view.nodeId}:${sample.key}", sample, precision[sample.key])
        }
    }
    internal fun active(): List<ActiveAssembly> = database.read { connection ->
        connection.rows("""SELECT n.id,n.source_id,n.tenant_id,s.revision FROM iot_node n
            JOIN iot_assembly_state s ON s.owner_id=n.id
            WHERE n.kind='DEVICE' AND NOT n.archived AND s.enabled ORDER BY n.id""") {
            ActiveAssembly(AssemblyOwner(AssemblyKind.DEVICE, it.getLong("source_id").toString()), it.getLong("id"), it.getLong("revision").toString(), it.nullableLong("tenant_id"))
        }
    }

    internal fun checkpoints(view: AssemblyView): Map<String, ConnectionCheckpoint> = database.read { connection ->
        connection.rows("SELECT * FROM iot_connection_collection_state WHERE device_node_id=? AND configuration_revision=?", view.nodeId.nodeId(), view.revision) {
            val id = it.getLong("connection_id").toString()
            id to ConnectionCheckpoint(id, requireNotNull(it.instant("next_poll_at")), it.getInt("failures"))
        }.toMap()
    }

    internal fun append(view: AssemblyView, connectionId: String, samples: List<PropertySample>, nextPollAt: Instant, failures: Int, connectionError: String? = null) {
        // 历史数据线性拟合压缩（白皮书 §5.2.5）：按变量设置的历史保存精度在这里生效。
        // 只影响历史表；最新值表始终写入，实时画面不能因为压缩而滞后。
        val retained = compressHistory(view, samples)
        // 静默超时也强制提交：设备停发且不再来新样本时，尾部点不能一直留在内存里。
        val expired = historyBuffer.flushExpired(view.nodeId, System.currentTimeMillis()).map { it.second }
        val history = retained + expired
        database.transaction { connection ->
            if (!connection.isCurrent(view)) return@transaction
            val now = Instant.now()
            if (history.isNotEmpty() && !connection.sqlite) connection.rows("SELECT iot_ensure_aggregate_partition(?)", now.utc()) { Unit }
            history.forEach { writeHistory(connection, view, it, now) }
            // 最新值不压缩：每个采样都要反映到实时画面。
            samples.forEach { sample ->
                val values = arrayOf<Any?>(sample.propertyId.nodeId(), view.nodeId.nodeId(), now.utc(), sample.key,
                    database.mapper.writeValueAsString(sample.value), database.mapper.writeValueAsString(sample.rawValue), sample.quality,
                    sample.sourceTimeMillis?.let { Instant.ofEpochMilli(it).utc() }, sample.error?.take(1000))
                connection.execute("""INSERT INTO iot_aggregate_latest(property_id,device_node_id,sampled_at,identifier,value,raw_value,quality,source_time,error)
                    VALUES (?,?,?,?,${connection.jsonParameter},${connection.jsonParameter},?,?,?) ON CONFLICT(property_id) DO UPDATE SET
                    sampled_at=EXCLUDED.sampled_at,identifier=EXCLUDED.identifier,value=EXCLUDED.value,raw_value=EXCLUDED.raw_value,
                    quality=EXCLUDED.quality,source_time=EXCLUDED.source_time,error=EXCLUDED.error
                    WHERE iot_aggregate_latest.sampled_at<=EXCLUDED.sampled_at""", *values)
            }
            // 状态按「有没有读到东西」分三档，而不是「有没有坏点」：
            // 现场网关会稳定丢某一两个块（短连接、单客户端槽位），若把部分成功也标成 ERROR，
            // 运维看到的就是满屏红色，真正离线反而淹没在里面。坏点自身的质量字段仍然是坏的。
            val healthy = samples.count { it.quality == "OK" }
            val firstBad = samples.firstOrNull { it.quality != "OK" }?.let { it.error ?: it.quality }
            val error = connectionError ?: firstBad
            val state = when {
                connectionError != null -> "ERROR"
                samples.isEmpty() -> "ERROR"
                healthy == samples.size -> "RUNNING"
                healthy > 0 -> "DEGRADED"
                else -> "ERROR"
            }
            connection.execute("""INSERT INTO iot_connection_collection_state(device_node_id,connection_id,configuration_revision,last_attempt_at,last_success_at,next_poll_at,failures,state,error)
                VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(device_node_id,connection_id) DO UPDATE SET configuration_revision=EXCLUDED.configuration_revision,
                last_attempt_at=EXCLUDED.last_attempt_at,last_success_at=COALESCE(EXCLUDED.last_success_at,iot_connection_collection_state.last_success_at),
                next_poll_at=EXCLUDED.next_poll_at,failures=EXCLUDED.failures,state=EXCLUDED.state,error=EXCLUDED.error""",
                view.nodeId.nodeId(), connectionId.nodeId(), view.revision, now.utc(), now.takeIf { healthy > 0 }?.utc(), nextPollAt.utc(), failures,
                state, error?.take(1000))
        }
    }

    /** 采集任务取消、配置改版或应用关闭时提交该视图残留的待定点。 */
    internal fun flushHistory(view: AssemblyView) {
        val pending = historyBuffer.flush(view.nodeId).map { it.second }
        if (pending.isEmpty()) return
        database.transaction { connection ->
            // 刻意不校验 revision：改版时旧版本已非 current，但已采到的历史样本仍应保留。
            val now = Instant.now()
            if (!connection.sqlite) connection.rows("SELECT iot_ensure_aggregate_partition(?)", now.utc()) { Unit }
            pending.forEach { writeHistory(connection, view, it, now) }
        }
    }

    private fun writeHistory(connection: Connection, view: AssemblyView, sample: PropertySample, now: Instant) {
        val values = arrayOf<Any?>(sample.propertyId.nodeId(), view.nodeId.nodeId(), now.utc(), sample.key,
            database.mapper.writeValueAsString(sample.value), database.mapper.writeValueAsString(sample.rawValue), sample.quality,
            sample.sourceTimeMillis?.let { Instant.ofEpochMilli(it).utc() }, sample.error?.take(1000))
        connection.execute("""INSERT INTO iot_aggregate_telemetry(property_id,device_node_id,sampled_at,identifier,value,raw_value,quality,source_time,error,configuration_revision,tenant_id)
            VALUES (?,?,?,?,${connection.jsonParameter},${connection.jsonParameter},?,?,?,?,(SELECT tenant_id FROM iot_node WHERE id=?))""",
            *values, view.revision, view.nodeId.nodeId())
    }

    internal fun event(view: AssemblyView, event: ThingEvent) = database.transaction { connection ->
        if (connection.isCurrent(view)) connection.execute("""INSERT INTO iot_observed_event(device_node_id,tenant_id,configuration_revision,interaction_key,source,source_time,data)
            VALUES (?,(SELECT tenant_id FROM iot_node WHERE id=?),?,?,?,?,${connection.jsonParameter})""",
            view.nodeId.nodeId(), view.nodeId.nodeId(), view.revision, event.key, event.source.name,
            event.sourceTimeMillis?.let { Instant.ofEpochMilli(it).utc() }, database.mapper.writeValueAsString(event.data))
        Unit
    }
}

internal fun Connection.isCurrent(view: AssemblyView): Boolean = rows("""SELECT s.owner_id FROM iot_assembly_state s JOIN iot_node n ON n.id=s.owner_id
    WHERE s.owner_id=? AND s.revision=? AND s.enabled AND NOT n.archived${if (sqlite) "" else " FOR SHARE OF n,s"}""", view.nodeId.nodeId(), view.revision.toLong()) { true }.isNotEmpty()
fun ResultSet.instant(column: String): Instant? =
    if (statement.connection.sqlite) getTimestamp(column)?.toInstant() else getObject(column, OffsetDateTime::class.java)?.toInstant()
fun Instant.utc(): OffsetDateTime = atOffset(ZoneOffset.UTC)
