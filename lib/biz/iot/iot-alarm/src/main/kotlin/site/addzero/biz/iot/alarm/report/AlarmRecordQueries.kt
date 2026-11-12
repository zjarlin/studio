package site.addzero.biz.iot.alarm.report

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.Timestamp
import java.time.Duration
import java.time.Instant

/** 一条告警记录的精简视图。 */
data class AlarmRecord(
    val id: Long,
    val alarmTime: Instant?,
    val recoverTime: Instant?,
    val metricCode: String?,
    val metricName: String?,
    val level: String?,
    val type: String?,
    val content: String?,
    val processStatus: String?,
    val deviceId: Long?,
)

/** 告警记录分页结果。 */
data class AlarmRecordPage(val list: List<AlarmRecord>, val total: Long)

/** 排序字段：仅允许白名单，避免把用户输入拼进 SQL。 */
enum class AlarmSortField(val column: String) {
    ALARM_TIME("alarm_time"),
    LEVEL("alarm_level"),
    METRIC("metric_code"),
    PROCESS_STATUS("process_status"),
}

/**
 * 内置 SQL 的记录查询：白皮书 §5.7.11 要求可查询告警数据，§5.7.8 要求支持按
 * 类别、级别等条件筛选。这里提供时间窗 + 设备/级别/类型过滤 + 白名单排序 + 分页，
 * 与统计查询共用 [AlarmFilter]，查询按租户隔离。
 */
@Single
class AlarmRecordQueries(
    private val source: HikariDataSource,
    private val context: CallContextProvider,
) {
    fun page(
        from: Instant,
        to: Instant,
        filter: AlarmFilter = AlarmFilter(),
        pageNo: Int = 1,
        pageSize: Int = 20,
        sortField: AlarmSortField = AlarmSortField.ALARM_TIME,
        descending: Boolean = true,
    ): AlarmRecordPage {
        require(from < to && Duration.between(from, to) <= Duration.ofDays(31)) { "查询范围须大于零且不超过 31 天" }
        require(pageNo in 1..100000 && pageSize in 1..200) { "分页参数无效" }
        val tenant = context.current.visitTenantId

        val where = StringBuilder("deleted=0 AND alarm_time>=? AND alarm_time<?")
        val values = mutableListOf<Any?>(Timestamp.from(from), Timestamp.from(to))
        if (tenant != null) {
            where.append(" AND tenant_id=?")
            values.add(tenant)
        }
        filter.deviceId?.let { where.append(" AND device_id=?"); values.add(it) }
        if (filter.levels.isNotEmpty()) {
            where.append(" AND alarm_level IN (").append(filter.levels.joinToString(",") { "?" }).append(")")
            values.addAll(filter.levels)
        }
        if (filter.types.isNotEmpty()) {
            where.append(" AND alarm_type IN (").append(filter.types.joinToString(",") { "?" }).append(")")
            values.addAll(filter.types)
        }
        filter.metric?.takeIf(String::isNotBlank)?.let { keyword ->
            where.append(" AND (metric_code LIKE ? OR metric_name LIKE ?)")
            val like = "%$keyword%"
            values.add(like); values.add(like)
        }
        filter.categoryId?.let { category ->
            where.append(" AND device_id IN (SELECT device_id FROM device_category_mapping WHERE iot_device_category_do_id=?)")
            values.add(category)
        }

        val direction = if (descending) "DESC" else "ASC"
        // 二级排序固定按 id，保证分页在时间相同时稳定。
        val orderBy = "${sortField.column} $direction,id $direction"

        return source.connection.use { connection ->
            val total = connection.query(
                "SELECT count(*) FROM iot_fault_alarm WHERE $where",
                values,
            ) { it.getLong(1) }.single()
            val rows = connection.query(
                "SELECT id,alarm_time,recover_time,metric_code,metric_name,alarm_level,alarm_type,alarm_content,process_status,device_id " +
                    "FROM iot_fault_alarm WHERE $where ORDER BY $orderBy LIMIT ? OFFSET ?",
                values + listOf(pageSize, (pageNo - 1) * pageSize),
            ) { row ->
                AlarmRecord(
                    id = row.getLong("id"),
                    alarmTime = row.getTimestamp("alarm_time")?.toInstant(),
                    recoverTime = row.getTimestamp("recover_time")?.toInstant(),
                    metricCode = row.getString("metric_code"),
                    metricName = row.getString("metric_name"),
                    level = row.getString("alarm_level"),
                    type = row.getString("alarm_type"),
                    content = row.getString("alarm_content"),
                    processStatus = row.getString("process_status"),
                    deviceId = row.getLong("device_id").takeIf { !row.wasNull() },
                )
            }
            AlarmRecordPage(rows, total)
        }
    }

    private fun <T> Connection.query(sql: String, values: List<Any?>, map: (java.sql.ResultSet) -> T): List<T> =
        prepareStatement(sql).use { statement ->
            bind(statement, values)
            statement.executeQuery().use { result -> buildList { while (result.next()) add(map(result)) } }
        }

    private fun bind(statement: PreparedStatement, values: List<Any?>) {
        var index = 1
        for (value in values) {
            if (value is List<*>) {
                for (element in value) statement.setObject(index++, element)
            } else {
                statement.setObject(index++, value)
            }
        }
    }
}
