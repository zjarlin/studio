package site.addzero.biz.iot.assembly

import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.ResultSet
import java.sql.Timestamp
import java.time.OffsetDateTime
import java.util.UUID

/** 聚合手写 SQL 的方言边界；SQLite 桌面宿主使用单连接和单实例。 */
internal val Connection.sqlite: Boolean get() = metaData.databaseProductName == "SQLite"
internal val Connection.jsonParameter: String get() = if (sqlite) "?" else "?::jsonb"
internal val Connection.nowSql: String get() = if (sqlite) "(unixepoch('subsec') * 1000)" else "now()"
internal val Connection.updateLock: String get() = if (sqlite) "" else " FOR UPDATE"

/** 遥测 value 列在 PostgreSQL 是 jsonb、在 SQLite 是文本；统计只聚合真正的 JSON 数值。 */
internal val Connection.numericValueSql: String
    get() = if (sqlite) {
        "CASE WHEN json_valid(value) AND json_type(value) IN ('integer','real') THEN CAST(json_extract(value,'$') AS REAL) END"
    } else {
        "CASE WHEN jsonb_typeof(value)='number' THEN (value #>> '{}')::double precision END"
    }

/** 把时间列换算成毫秒纪元，供按时间分桶聚合使用；两种方言的存储格式不同。 */
internal fun Connection.epochMillisSql(column: String): String = if (sqlite) {
    // SQLite 由 sqlite-jdbc 写入时间时按整数毫秒存储；若为文本日期则退回 julianday 解析。
    "CASE WHEN typeof($column)='text' THEN CAST(ROUND((julianday($column) - 2440587.5) * 86400000) AS INTEGER) ELSE CAST($column AS INTEGER) END"
} else {
    "(extract(epoch from $column) * 1000)::bigint"
}

/** 判断 JSON 表达式是否为数组：PostgreSQL 用 jsonb_typeof，SQLite 用 json_type。 */
internal fun Connection.jsonArrayPredicate(expression: String): String =
    if (sqlite) "json_type($expression)='array'" else "jsonb_typeof($expression)='array'"

internal fun ResultSet.nullableDouble(column: String): Double? {
    val value = getDouble(column)
    return if (wasNull()) null else value
}

internal fun Connection.lockAggregate(key: String) {
    check(!autoCommit) { "聚合锁必须位于事务内" }
    if (!sqlite) rows("SELECT pg_advisory_xact_lock(hashtextextended(?,0))", key) { Unit }
}

internal fun PreparedStatement.bindValues(values: Array<out Any?>) {
    val sqlite = connection.sqlite
    values.forEachIndexed { index, value ->
        when {
            sqlite && value is OffsetDateTime -> setTimestamp(index + 1, Timestamp.from(value.toInstant()))
            sqlite && value is UUID -> setString(index + 1, value.toString())
            else -> setObject(index + 1, value)
        }
    }
}

internal fun ResultSet.nullableLong(column: String): Long? {
    val value = getLong(column)
    return if (wasNull()) null else value
}
