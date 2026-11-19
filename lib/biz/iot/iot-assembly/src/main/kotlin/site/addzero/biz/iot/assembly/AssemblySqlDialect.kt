package site.addzero.biz.iot.assembly

import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.ResultSet
import java.sql.Timestamp
import java.time.OffsetDateTime
import java.util.UUID

/** 聚合手写 SQL 的方言边界；SQLite 桌面宿主使用单连接和单实例。 */
val Connection.sqlite: Boolean get() = metaData.databaseProductName == "SQLite"
val Connection.jsonParameter: String get() = if (sqlite) "?" else "?::jsonb"
val Connection.nowSql: String get() = if (sqlite) "(unixepoch('subsec') * 1000)" else "now()"
val Connection.updateLock: String get() = if (sqlite) "" else " FOR UPDATE"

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

/**
 * 把时间列按 UTC 毫秒纪元截断到分钟/小时/天，供跨方言趋势分桶使用。
 *
 * 返回 bigint 毫秒而不是本地时间字符串：两种方言的时间列存储格式不同
 * （PG timestamptz / SQLite 整数毫秒），统一换算后再分桶可避免时区与格式漂移。
 */
fun Connection.bucketStartSql(column: String, bucket: String): String {
    val spanMillis = when (bucket) {
        "minute" -> 60_000L
        "hour" -> 3_600_000L
        "day" -> 86_400_000L
        else -> throw IllegalArgumentException("不支持的时间桶: $bucket")
    }
    return "(((${epochMillisSql(column)}) / $spanMillis) * $spanMillis)"
}

/** 判断 JSON 表达式是否为数组：PostgreSQL 用 jsonb_typeof，SQLite 用 json_type。 */
fun Connection.jsonArrayPredicate(expression: String): String =
    if (sqlite) "json_type($expression)='array'" else "jsonb_typeof($expression)='array'"

fun ResultSet.nullableDouble(column: String): Double? {
    val value = getDouble(column)
    return if (wasNull()) null else value
}

fun Connection.lockAggregate(key: String) {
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

fun ResultSet.nullableLong(column: String): Long? {
    val value = getLong(column)
    return if (wasNull()) null else value
}
