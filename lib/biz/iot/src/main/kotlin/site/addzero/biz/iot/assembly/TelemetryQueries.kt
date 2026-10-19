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
        connection.rows("""SELECT CAST(l.property_id AS TEXT) AS id,l.* FROM iot_aggregate_latest l
            JOIN iot_node p ON p.id=l.property_id AND NOT p.archived
            WHERE l.device_node_id=? ORDER BY l.identifier""", node, map = ::sample)
    }

    fun history(owner: AssemblyOwner, from: Instant, to: Instant, propertyId: String?, limit: Int): List<ObservationSample> = database.read { connection ->
        require(from < to && Duration.between(from, to) <= Duration.ofDays(31)) { "查询范围须大于零且不超过 31 天" }
        require(limit in 1..1000) { "查询条数须为 1 至 1000" }
        val node = database.owner(connection, owner)
        val property = propertyId?.nodeId()
        connection.rows("""SELECT * FROM iot_aggregate_telemetry WHERE device_node_id=? AND sampled_at>=? AND sampled_at<?
            AND (CAST(? AS BIGINT) IS NULL OR property_id=?) ORDER BY sampled_at DESC,id DESC LIMIT ?""", node, from.utc(), to.utc(), property, property, limit, map = ::sample)
    }

    /**
     * 分页历史。propertyKey 非空时只返回该点位的样本；筛选同时作用于总数与当前页，
     * 否则「共 N 条」与实际行数会互相打架。空字符串按不筛选处理。
     */
    fun historyPage(owner: AssemblyOwner, from: Instant, to: Instant, pageNo: Int, pageSize: Int, propertyKey: String? = null): ObservationPage = database.read { connection ->
        require(from < to && Duration.between(from, to) <= Duration.ofDays(31)) { "查询范围须大于零且不超过 31 天" }
        require(pageNo in 1..100000 && pageSize in 1..100) { "分页参数无效" }
        val node = database.owner(connection, owner)
        val property = propertyKey?.takeIf { it.isNotBlank() }
        val total = connection.rows("""SELECT count(*) FROM iot_aggregate_telemetry WHERE device_node_id=? AND sampled_at>=? AND sampled_at<?
            AND (CAST(? AS TEXT) IS NULL OR identifier=?)""",
            node, from.utc(), to.utc(), property, property) { it.getLong(1) }.single()
        val rows = connection.rows("""SELECT * FROM iot_aggregate_telemetry WHERE device_node_id=? AND sampled_at>=? AND sampled_at<?
            AND (CAST(? AS TEXT) IS NULL OR identifier=?)
            ORDER BY sampled_at DESC,id DESC LIMIT ? OFFSET ?""",
            node, from.utc(), to.utc(), property, property, pageSize, (pageNo - 1) * pageSize, map = ::sample)
        ObservationPage(rows, total)
    }

    /**
     * 内置统计查询：按点位聚合时间窗内的最小/最大/平均与计数，直接返回统计值。
     * 空值和布尔/文本等非数值不参与计算，与趋势面板的语义一致。
     */
    fun statistics(owner: AssemblyOwner, from: Instant, to: Instant): List<PropertyStatistics> = database.read { connection ->
        require(from < to && Duration.between(from, to) <= Duration.ofDays(31)) { "查询范围须大于零且不超过 31 天" }
        val node = database.owner(connection, owner)
        val numeric = connection.numericValueSql
        connection.rows("""SELECT identifier,
                count(CASE WHEN $numeric IS NOT NULL THEN 1 END) AS counted,
                min($numeric) AS min_value, max($numeric) AS max_value, avg($numeric) AS avg_value,
                min(sampled_at) AS first_at, max(sampled_at) AS last_at
            FROM iot_aggregate_telemetry
            WHERE device_node_id=? AND sampled_at>=? AND sampled_at<?
            GROUP BY identifier ORDER BY identifier""", node, from.utc(), to.utc()) {
            PropertyStatistics(it.getString("identifier"), it.getLong("counted"),
                it.nullableDouble("min_value"), it.nullableDouble("max_value"), it.nullableDouble("avg_value"),
                it.instant("first_at"), it.instant("last_at"))
        }
    }

    /**
     * 内置 SQL 的分组能力：按固定时间桶对单个点位做统计聚合，直接返回统计值序列。
     * bucketMillis 为桶宽；空值/非数值样本只计数。
     */
    fun bucketStatistics(
        owner: AssemblyOwner,
        propertyId: String,
        from: Instant,
        to: Instant,
        bucketMillis: Long,
    ): List<BucketStatistics> = database.read { connection ->
        require(from < to && Duration.between(from, to) <= Duration.ofDays(31)) { "查询范围须大于零且不超过 31 天" }
        require(bucketMillis in 1000..Duration.ofDays(1).toMillis()) { "分桶宽度须在 1 秒至 24 小时之间" }
        val node = database.owner(connection, owner)
        val property = propertyId.nodeId()
        val numeric = connection.numericValueSql
        val epoch = connection.epochMillisSql("sampled_at")
        // 桶起点 = 窗口起点 + 向下取整的倍数，保证跨方言一致且可索引。
        val startMillis = from.toEpochMilli()
        val bucketExpr = "((($epoch) - $startMillis) / $bucketMillis) * $bucketMillis + $startMillis"
        connection.rows("""SELECT identifier,$bucketExpr AS bucket_at,
                count(CASE WHEN $numeric IS NOT NULL THEN 1 END) AS counted,
                min($numeric) AS min_value, max($numeric) AS max_value, avg($numeric) AS avg_value
            FROM iot_aggregate_telemetry
            WHERE device_node_id=? AND property_id=? AND sampled_at>=? AND sampled_at<?
            GROUP BY identifier,bucket_at ORDER BY bucket_at""", node, property, from.utc(), to.utc()) {
            BucketStatistics(it.getString("identifier"), it.getLong("bucket_at"), it.getLong("counted"),
                it.nullableDouble("min_value"), it.nullableDouble("max_value"), it.nullableDouble("avg_value"))
        }
    }

    fun status(owner: AssemblyOwner): List<ConnectionStatus> = database.read { connection ->
        val node = database.owner(connection, owner)
        connection.rows("""SELECT c.id,s.last_attempt_at,s.last_success_at,s.error,
            CASE WHEN NOT a.enabled OR NOT c.enabled THEN 'DISABLED'
                 WHEN s.connection_id IS NULL OR s.configuration_revision<>CAST(a.revision AS TEXT) THEN 'WAITING'
                 WHEN s.next_poll_at<? THEN 'STALE' ELSE s.state END AS effective_state
            FROM base_node_relation l JOIN iot_connection c ON c.id=l.to_node_id JOIN iot_assembly_state a ON a.owner_id=l.from_node_id
            LEFT JOIN iot_connection_collection_state s ON s.device_node_id=l.from_node_id AND s.connection_id=c.id
            WHERE l.from_node_id=? AND l.relation='USES_CONNECTION' ORDER BY c.name""", Instant.now().minusSeconds(120).utc(), node) {
            ConnectionStatus(it.getLong("id").toString(), it.getString("effective_state"), it.instant("last_attempt_at"), it.instant("last_success_at"), it.getString("error"))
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
        PropertySample(row.getLong("property_id").toString(), row.getString("identifier"),
            row.getString("value")?.let { database.mapper.readValue(it, Any::class.java) },
            row.getString("raw_value")?.let { database.mapper.readValue(it, Any::class.java) }, row.getString("quality"),
            row.instant("source_time")?.toEpochMilli(), row.getString("error")))
}
