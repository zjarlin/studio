package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.iot.runtime.PropertySample
import java.sql.ResultSet
import java.time.Duration
import java.time.Instant

@Single
class TelemetryQueries(private val database: AssemblyDatabase) {
    fun latest(owner: AssemblyOwner): List<ObservationSample> = database.read { connection ->
        val node = database.owner(connection, owner)
        connection.rows("""SELECT l.property_id::text AS id,l.* FROM iot_aggregate_latest l
            JOIN iot_node p ON p.id=l.property_id AND NOT p.archived
            WHERE l.device_node_id=? ORDER BY l.identifier""", node, map = ::sample)
    }

    fun history(owner: AssemblyOwner, from: Instant, to: Instant, propertyId: String?, limit: Int): List<ObservationSample> = database.read { connection ->
        require(from < to && Duration.between(from, to) <= Duration.ofDays(31)) { "查询范围须大于零且不超过 31 天" }
        require(limit in 1..1000) { "查询条数须为 1 至 1000" }
        val node = database.owner(connection, owner)
        val property = propertyId?.nodeId()
        connection.rows("""SELECT * FROM iot_aggregate_telemetry WHERE device_node_id=? AND sampled_at>=? AND sampled_at<?
            AND (?::uuid IS NULL OR property_id=?) ORDER BY sampled_at DESC,id DESC LIMIT ?""", node, from.utc(), to.utc(), property, property, limit, map = ::sample)
    }

    fun historyPage(owner: AssemblyOwner, from: Instant, to: Instant, pageNo: Int, pageSize: Int): ObservationPage = database.read { connection ->
        require(from < to && Duration.between(from, to) <= Duration.ofDays(31)) { "查询范围须大于零且不超过 31 天" }
        require(pageNo in 1..100000 && pageSize in 1..100) { "分页参数无效" }
        val node = database.owner(connection, owner)
        val total = connection.rows("SELECT count(*) FROM iot_aggregate_telemetry WHERE device_node_id=? AND sampled_at>=? AND sampled_at<?",
            node, from.utc(), to.utc()) { it.getLong(1) }.single()
        val rows = connection.rows("""SELECT * FROM iot_aggregate_telemetry WHERE device_node_id=? AND sampled_at>=? AND sampled_at<?
            ORDER BY sampled_at DESC,id DESC LIMIT ? OFFSET ?""", node, from.utc(), to.utc(), pageSize, (pageNo - 1) * pageSize, map = ::sample)
        ObservationPage(rows, total)
    }

    fun status(owner: AssemblyOwner): List<ConnectionStatus> = database.read { connection ->
        val node = database.owner(connection, owner)
        connection.rows("""SELECT c.id,s.last_attempt_at,s.last_success_at,s.error,
            CASE WHEN NOT a.enabled OR NOT c.enabled THEN 'DISABLED'
                 WHEN s.connection_id IS NULL OR s.configuration_revision<>a.revision::text THEN 'WAITING'
                 WHEN s.next_poll_at<now()-interval '2 minutes' THEN 'STALE' ELSE s.state END AS effective_state
            FROM iot_node_link l JOIN iot_connection c ON c.id=l.to_node_id JOIN iot_assembly_state a ON a.owner_id=l.from_node_id
            LEFT JOIN iot_connection_collection_state s ON s.device_node_id=l.from_node_id AND s.connection_id=c.id
            WHERE l.from_node_id=? AND l.relation='USES_CONNECTION' ORDER BY c.name""", node) {
            ConnectionStatus(it.uuid("id").toString(), it.getString("effective_state"), it.instant("last_attempt_at"), it.instant("last_success_at"), it.getString("error"))
        }
    }

    fun events(owner: AssemblyOwner, after: String?, limit: Int): List<ObservedEvent> = database.read { connection ->
        val node = database.owner(connection, owner)
        val cursor = after?.let { requireNotNull(it.toLongOrNull()) { "事件游标无效" } } ?: 0
        require(cursor >= 0 && limit in 1..1000) { "事件查询参数无效" }
        connection.rows("SELECT * FROM iot_observed_event WHERE device_node_id=? AND id>? ORDER BY id LIMIT ?", node, cursor, limit) {
            ObservedEvent(it.getLong("id").toString(), it.getString("interaction_key"), it.getString("source"), it.instant("source_time"), requireNotNull(it.instant("received_at")),
                it.getString("data")?.let { value -> database.mapper.readValue(value, Any::class.java) })
        }
    }

    private fun sample(row: ResultSet) = ObservationSample(row.getString("id"), requireNotNull(row.instant("sampled_at")),
        PropertySample(row.uuid("property_id").toString(), row.getString("identifier"),
            row.getString("value")?.let { database.mapper.readValue(it, Any::class.java) },
            row.getString("raw_value")?.let { database.mapper.readValue(it, Any::class.java) }, row.getString("quality"),
            row.instant("source_time")?.toEpochMilli(), row.getString("error")))
}
