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
        return samples.flatMap { sample -> historyBuffer.accept(sample.key, sample, precision[sample.key]) }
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
        database.transaction { connection ->
            if (!connection.isCurrent(view)) return@transaction
            val now = Instant.now()
            if (retained.isNotEmpty() && !connection.sqlite) connection.rows("SELECT iot_ensure_aggregate_partition(?)", now.utc()) { Unit }
            retained.forEach { sample ->
                val values = arrayOf<Any?>(sample.propertyId.nodeId(), view.nodeId.nodeId(), now.utc(), sample.key,
                    database.mapper.writeValueAsString(sample.value), database.mapper.writeValueAsString(sample.rawValue), sample.quality,
                    sample.sourceTimeMillis?.let { Instant.ofEpochMilli(it).utc() }, sample.error?.take(1000))
                connection.execute("""INSERT INTO iot_aggregate_telemetry(property_id,device_node_id,sampled_at,identifier,value,raw_value,quality,source_time,error,configuration_revision,tenant_id)
                    VALUES (?,?,?,?,${connection.jsonParameter},${connection.jsonParameter},?,?,?,?,(SELECT tenant_id FROM iot_node WHERE id=?))""", *values, view.revision, view.nodeId.nodeId())
            }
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
            val error = connectionError ?: samples.firstOrNull { it.quality != "OK" }?.let { it.error ?: it.quality }
            connection.execute("""INSERT INTO iot_connection_collection_state(device_node_id,connection_id,configuration_revision,last_attempt_at,last_success_at,next_poll_at,failures,state,error)
                VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(device_node_id,connection_id) DO UPDATE SET configuration_revision=EXCLUDED.configuration_revision,
                last_attempt_at=EXCLUDED.last_attempt_at,last_success_at=COALESCE(EXCLUDED.last_success_at,iot_connection_collection_state.last_success_at),
                next_poll_at=EXCLUDED.next_poll_at,failures=EXCLUDED.failures,state=EXCLUDED.state,error=EXCLUDED.error""",
                view.nodeId.nodeId(), connectionId.nodeId(), view.revision, now.utc(), now.takeIf { error == null }?.utc(), nextPollAt.utc(), failures,
                if (error == null) "RUNNING" else "ERROR", error?.take(1000))
        }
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
internal fun ResultSet.instant(column: String): Instant? =
    if (statement.connection.sqlite) getTimestamp(column)?.toInstant() else getObject(column, OffsetDateTime::class.java)?.toInstant()
internal fun Instant.utc(): OffsetDateTime = atOffset(ZoneOffset.UTC)
