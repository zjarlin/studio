package site.addzero.starter.studio

import site.addzero.platform.core.ValidationException
import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ObjectNode
import java.time.LocalDateTime

internal data class DynamicQuery(
    val where: DynamicSql,
    val orderSql: String,
)

internal data class DynamicSql(
    val sql: String = "",
    val values: List<Any?> = emptyList(),
) {
    operator fun plus(other: DynamicSql): DynamicSql = DynamicSql(sql + other.sql, values + other.values)
}

internal data class DynamicMutation(
    val assignments: List<String>,
    val values: List<Any?>,
)

internal fun DynamicCrudModel.scope(tenantId: Long?): DynamicSql =
    tenantColumn?.takeIf { tenantId != null }?.let { column ->
        DynamicSql(" AND ${column.quoted()} = ?", listOf(tenantId))
    } ?: DynamicSql()

internal fun DynamicCrudModel.activeScope(): DynamicSql {
    val predicates = buildList {
        deletedColumn?.let { column -> add("${column.quoted()} = 0") }
        deletedTimeColumn?.let { column -> add("${column.quoted()} IS NULL") }
    }
    return if (predicates.isEmpty()) DynamicSql() else DynamicSql(" AND ${predicates.joinToString(" AND ")}")
}

internal fun DynamicCrudModel.deleteMutation(updaterId: Long?): DynamicMutation {
    if (deletedColumn == null && deletedTimeColumn == null) return DynamicMutation(emptyList(), emptyList())
    val assignments = mutableListOf<String>()
    val values = mutableListOf<Any?>()
    deletedColumn?.let { column -> assignments += "${column.quoted()} = ?"; values += 1 }
    deletedTimeColumn?.let { column -> assignments += "${column.quoted()} = ?"; values += LocalDateTime.now() }
    columnsByProperty["updateTime"]?.let { column ->
        assignments += "${column.quoted()} = ?"
        values += LocalDateTime.now()
    }
    columnsByProperty["updater"]?.let { column ->
        assignments += "${column.quoted()} = ?"
        values += updaterId
    }
    versionColumn?.let { column -> assignments += "${column.quoted()} = ${column.quoted()} + 1" }
    return DynamicMutation(assignments, values)
}

internal fun DynamicCrudModel.query(
    parameters: Map<String, List<String>>,
    tenantId: Long?,
): DynamicQuery {
    val ordinary = queryFields.filterNot { field -> field.operator == "KEYWORD" }.mapNotNull { field ->
        field.toSql(this, parameters)
    }
    val keywords = queryFields.filter { field -> field.operator == "KEYWORD" }
        .groupBy(DynamicQueryField::parameterName)
        .mapNotNull { (parameterName, fields) -> keywordSql(parameterName, fields, parameters) }
    val where = (ordinary + keywords).fold(scope(tenantId) + activeScope(), DynamicSql::plus)
    return DynamicQuery(where, orderSql())
}

internal fun DynamicCrudModel.bodyQuery(input: ObjectNode, tenantId: Long?): DynamicQuery {
    val unknown = input.properties().map { entry -> entry.key }.filterNot(columnsByProperty::containsKey)
    if (unknown.isNotEmpty()) throw ValidationException("模型 $modelCode 不存在字段: ${unknown.sorted().joinToString()}")
    val conditions = input.properties().mapNotNull { (name, node) ->
        node.takeUnless(JsonNode::isNull)?.let { value ->
            val column = columnsByProperty.getValue(name)
            if (column.serialized) {
                throw ValidationException("JSON 字段 $name 不支持条件查询")
            }
            val operator = if (column.kotlinType.substringAfterLast('.').startsWith("String")) "ILIKE" else "="
            val converted = column.convertQuery(value.asString())
            DynamicSql(" AND ${column.quoted()} $operator ?", listOf(converted))
        }
    }
    val where = conditions.fold(scope(tenantId) + activeScope(), DynamicSql::plus)
    return DynamicQuery(where, orderSql())
}

private fun DynamicCrudModel.keywordSql(
    parameterName: String,
    fields: List<DynamicQueryField>,
    parameters: Map<String, List<String>>,
): DynamicSql? {
    val value = parameters.values(parameterName).firstOrNull()
    if (value == null) {
        if (fields.any(DynamicQueryField::required)) throw ValidationException("请求参数 $parameterName 不能为空")
        return null
    }
    val columns = fields.map { field -> requireQueryColumn(field.propertyName) }
    require(columns.all { column -> column.kotlinType.substringAfterLast('.').startsWith("String") }) {
        "KEYWORD 只支持字符串字段: $parameterName"
    }
    return DynamicSql(
        sql = " AND (${columns.joinToString(" OR ") { column -> "${column.quoted()} ILIKE ?" }})",
        values = columns.map { "%$value%" },
    )
}

private fun DynamicQueryField.toSql(
    model: DynamicCrudModel,
    parameters: Map<String, List<String>>,
): DynamicSql? {
    val values = parameters.values(parameterName)
    val column = model.requireQueryColumn(propertyName)
    if (required && values.isEmpty()) throw ValidationException("请求参数 $parameterName 不能为空")
    return when (operator) {
        "EQ", "NE", "GT", "GE", "LT", "LE" -> values.firstOrNull()?.let { value ->
            DynamicSql(" AND ${column.quoted()} ${operator.sqlOperator()} ?", listOf(column.convertQuery(value)))
        }
        "IS_NULL" -> values.firstOrNull()?.let { DynamicSql(" AND ${column.quoted()} IS NULL") }
        "IS_NOT_NULL" -> values.firstOrNull()?.let { DynamicSql(" AND ${column.quoted()} IS NOT NULL") }
        "LIKE" -> values.firstOrNull()?.let { value -> DynamicSql(" AND ${column.quoted()} ILIKE ?", listOf("%$value%")) }
        "STARTS_WITH" -> values.firstOrNull()?.let { value -> DynamicSql(" AND ${column.quoted()} LIKE ?", listOf("$value%")) }
        "ENDS_WITH" -> values.firstOrNull()?.let { value -> DynamicSql(" AND ${column.quoted()} LIKE ?", listOf("%$value")) }
        "IN", "NOT_IN" -> values.takeIf(List<String>::isNotEmpty)?.let { items ->
            val placeholders = items.joinToString(",") { "?" }
            DynamicSql(
                " AND ${column.quoted()} ${if (operator == "IN") "IN" else "NOT IN"} ($placeholders)",
                items.map(column::convertQuery),
            )
        }
        "BETWEEN" -> rangeSql(
            column,
            values.firstOrNull(),
            endParameterName?.let(parameters::values)?.firstOrNull(),
        )
        "TIME_RANGE" -> rangeSql(
            column,
            values.getOrNull(0) ?: parameters["$parameterName[0]"]?.firstOrNull(),
            values.getOrNull(1) ?: parameters["$parameterName[1]"]?.firstOrNull(),
        )
        "STATE_SWITCH" -> values.firstOrNull()?.let { value ->
            val stateCase = stateCases.firstOrNull { candidate -> candidate.parameterValue == value }
                ?: throw ValidationException("请求参数 $parameterName 取值无效")
            stateCase.toSql(column)
        }
        else -> throw ValidationException("动态 CRUD 不支持查询操作符: $operator")
    }
}

private fun DynamicStateCase.toSql(column: DynamicColumn): DynamicSql = when (operator) {
    "EQ", "NE", "GT", "GE", "LT", "LE" ->
        DynamicSql(" AND ${column.quoted()} ${operator.sqlOperator()} ?", listOf(column.convertQuery(expression)))
    "IS_NULL" -> DynamicSql(" AND ${column.quoted()} IS NULL")
    "IS_NOT_NULL" -> DynamicSql(" AND ${column.quoted()} IS NOT NULL")
    else -> throw ValidationException("状态开关不支持比较操作符: $operator")
}

private fun rangeSql(column: DynamicColumn, start: String?, end: String?): DynamicSql? {
    val predicates = mutableListOf<String>()
    val values = mutableListOf<Any?>()
    start?.takeIf(String::isNotBlank)?.let { value -> predicates += "${column.quoted()} >= ?"; values += column.convertQuery(value) }
    end?.takeIf(String::isNotBlank)?.let { value -> predicates += "${column.quoted()} <= ?"; values += column.convertQuery(value) }
    return if (predicates.isEmpty()) null else DynamicSql(" AND ${predicates.joinToString(" AND ")}", values)
}

private fun DynamicCrudModel.requireQueryColumn(propertyName: String): DynamicColumn =
    columnsByProperty[propertyName] ?: throw ValidationException("查询字段不存在: $modelCode.$propertyName")

private fun DynamicCrudModel.orderSql(): String {
    val resolved = orders.ifEmpty { listOf(DynamicOrder(idColumn.propertyName, ascending = false)) }.map { order ->
        val column = requireQueryColumn(order.propertyName)
        "${column.quoted()} ${if (order.ascending) "ASC" else "DESC"}"
    }
    return " ORDER BY ${resolved.joinToString(",")}"
}

private fun String.sqlOperator(): String = when (this) {
    "EQ" -> "="
    "NE" -> "<>"
    "GT" -> ">"
    "GE" -> ">="
    "LT" -> "<"
    "LE" -> "<="
    else -> error("不支持比较操作符: $this")
}

private fun Map<String, List<String>>.values(name: String): List<String> =
    (get(name) ?: get("$name[]")).orEmpty()
        .flatMap { value -> value.split(',') }
        .map(String::trim)
        .filter(String::isNotEmpty)

internal fun DynamicColumn.quoted(): String {
    require(DYNAMIC_SQL_IDENTIFIER.matches(dbColumn)) { "SQL 标识不合法: $dbColumn" }
    return "\"$dbColumn\""
}

internal fun DynamicColumn.convertQuery(value: String): Any = when (kotlinType.substringAfterLast('.').removeSuffix("?").lowercase()) {
    "long" -> value.toLongOrNull()
    "int", "integer", "short", "byte" -> value.toIntOrNull()
    "double", "float" -> value.toDoubleOrNull()
    "boolean", "bool" -> value.toBooleanStrictOrNull()
    else -> value
} ?: throw ValidationException("字段 $propertyName 的查询值类型错误")

private val DYNAMIC_SQL_IDENTIFIER = Regex("[a-z][a-z0-9_]*")
