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
    internal fun active(): List<ActiveAssembly> = database.read { connection ->
        connection.rows("""SELECT n.id,n.source_id,n.tenant_id,s.revision FROM iot_node n
            JOIN iot_assembly_state s ON s.owner_id=n.id
            WHERE n.kind='DEVICE' AND NOT n.archived AND s.enabled ORDER BY n.id""") {
            ActiveAssembly(AssemblyOwner(AssemblyKind.DEVICE, it.getLong("source_id").toString()), it.uuid("id"), it.getLong("revision").toString(), it.getObject("tenant_id") as Long?)
        }
    }

    internal fun pushBindings(): List<PushConnectionBinding> = database.read { connection ->
        connection.rows("""
            SELECT b.id,b.configuration,d.device_key
            FROM iot_driver_binding b
            JOIN iot_device d ON d.id=b.owner_node_id
            WHERE b.deleted=0 AND b.status=1 AND d.deleted=0 AND d.status=1
              AND b.configuration->>'transport'='MQTT'
              AND b.configuration->>'endpoint' LIKE 'mqtt:%'
              AND ${connection.jsonArrayPredicate("b.configuration->'subscribeTopics'")}
            ORDER BY b.id
        """.trimIndent()) { row ->
            val configuration = database.mapper.readTree(row.getString("configuration"))
            PushConnectionBinding(
                id = row.getLong("id"),
                connectionString = configuration["endpoint"]?.stringValue().orEmpty(),
                topics = configuration["subscribeTopics"]?.mapNotNull { it.stringValue()?.trim()?.takeIf(String::isNotEmpty) }.orEmpty(),
                fingerprint = configuration.toString(),
            )
        }.filter { it.connectionString.isNotBlank() && it.topics.isNotEmpty() }
    }

    internal fun checkpoints(view: AssemblyView): Map<String, ConnectionCheckpoint> = database.read { connection ->
        connection.rows("SELECT * FROM iot_connection_collection_state WHERE device_node_id=? AND configuration_revision=?", view.nodeId.nodeId(), view.revision) {
            val id = it.uuid("connection_id").toString()
            id to ConnectionCheckpoint(id, requireNotNull(it.instant("next_poll_at")), it.getInt("failures"))
        }.toMap()
    }

    internal fun append(view: AssemblyView, connectionId: String, samples: List<PropertySample>, nextPollAt: Instant, failures: Int, connectionError: String? = null) {
        database.transaction { connection ->
            if (!connection.isCurrent(view)) return@transaction
            val now = Instant.now()
            if (samples.isNotEmpty()) connection.rows("SELECT iot_ensure_aggregate_partition(?)", now.utc()) { Unit }
            samples.forEach { sample ->
                val values = arrayOf<Any?>(sample.propertyId.nodeId(), view.nodeId.nodeId(), now.utc(), sample.key,
                    database.mapper.writeValueAsString(sample.value), database.mapper.writeValueAsString(sample.rawValue), sample.quality,
                    sample.sourceTimeMillis?.let { Instant.ofEpochMilli(it).utc() }, sample.error?.take(1000))
                connection.execute("""INSERT INTO iot_aggregate_telemetry(property_id,device_node_id,sampled_at,identifier,value,raw_value,quality,source_time,error,configuration_revision,tenant_id)
                    VALUES (?,?,?,?,?::jsonb,?::jsonb,?,?,?,?,(SELECT tenant_id FROM iot_node WHERE id=?))""", *values, view.revision, view.nodeId.nodeId())
                connection.execute("""INSERT INTO iot_aggregate_latest(property_id,device_node_id,sampled_at,identifier,value,raw_value,quality,source_time,error)
                    VALUES (?,?,?,?,?::jsonb,?::jsonb,?,?,?) ON CONFLICT(property_id) DO UPDATE SET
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
            VALUES (?,(SELECT tenant_id FROM iot_node WHERE id=?),?,?,?,?,?::jsonb)""",
            view.nodeId.nodeId(), view.nodeId.nodeId(), view.revision, event.key, event.source.name,
            event.sourceTimeMillis?.let { Instant.ofEpochMilli(it).utc() }, database.mapper.writeValueAsString(event.data))
        Unit
    }
}

internal fun Connection.isCurrent(view: AssemblyView): Boolean = rows("""SELECT s.owner_id FROM iot_assembly_state s JOIN iot_node n ON n.id=s.owner_id
    WHERE s.owner_id=? AND s.revision=? AND s.enabled AND NOT n.archived FOR SHARE OF n,s""", view.nodeId.nodeId(), view.revision.toLong()) { true }.isNotEmpty()
internal fun ResultSet.instant(column: String): Instant? = getObject(column, OffsetDateTime::class.java)?.toInstant()
internal fun Instant.utc(): OffsetDateTime = atOffset(ZoneOffset.UTC)
