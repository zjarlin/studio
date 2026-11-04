package site.addzero.starter.studio

import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.PageResult
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.model.SnowflakeIdGenerator
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode
import java.math.BigDecimal
import java.sql.Connection
import java.sql.Date
import java.sql.PreparedStatement
import java.sql.ResultSet
import java.sql.Timestamp
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.util.UUID

internal class DynamicRecordStore(
    private val dataSource: HikariDataSource,
    private val callContextProvider: CallContextProvider,
    private val objectMapper: ObjectMapper,
) {
    private val idGenerator = SnowflakeIdGenerator()

    suspend fun create(model: DynamicCrudModel, input: ObjectNode): Map<String, Any?> =
        create(model, input, suppliedId = null)

    private suspend fun create(
        model: DynamicCrudModel,
        input: ObjectNode,
        suppliedId: Long?,
    ): Map<String, Any?> = io {
        val values = model.createValues(input, suppliedId)
        val columns = values.keys.toList()
        val sql = "INSERT INTO ${model.tableName.sqlName()} " +
            "(${columns.joinToString(",") { it.dbColumn.sqlName() }}) VALUES " +
            "(${columns.joinToString(",") { it.placeholder() }}) RETURNING ${model.idColumn.dbColumn.sqlName()}"
        val id = dataConnection().use { connection ->
            connection.prepareStatement(sql).use { statement ->
                statement.bind(values.values)
                statement.executeQuery().use { rows ->
                    rows.next()
                    rows.getLong(1)
                }
            }
        }
        requireNotNull(findBlocking(model, id)) { "动态 CRUD 创建后无法读取记录: ${model.modelCode}#$id" }
    }

    suspend fun upsert(model: DynamicCrudModel, input: ObjectNode): Map<String, Any?> {
        val id = input[model.idColumn.propertyName]?.takeUnless(JsonNode::isNull)?.asString()?.toLongOrNull()
        if (id == null || find(model, id) == null) {
            return create(model, input.without(model.idColumn.propertyName), suppliedId = id)
        }
        update(model, input)
        return requireNotNull(find(model, id)) { "动态 CRUD 更新后无法读取记录: ${model.modelCode}#$id" }
    }

    suspend fun update(model: DynamicCrudModel, input: ObjectNode): Int = io {
        val id = input.requiredId(model)
        val values = model.updateValues(input)
        val assignments = values.keys.map { column -> "${column.dbColumn.sqlName()} = ${column.placeholder()}" }.toMutableList()
        model.versionColumn?.let { version ->
            assignments += "${version.dbColumn.sqlName()} = ${version.dbColumn.sqlName()} + 1"
        }
        val scope = model.scope(callContextProvider.current.visitTenantId) + model.activeScope()
        val sql = "UPDATE ${model.tableName.sqlName()} SET ${assignments.joinToString(",")} " +
            "WHERE ${model.idColumn.dbColumn.sqlName()} = ?${scope.sql}"
        dataConnection().use { connection ->
            connection.prepareStatement(sql).use { statement ->
                var index = statement.bind(values.values)
                statement.setLong(index++, id)
                statement.bind(scope.values, index)
                statement.executeUpdate()
            }
        }
    }

    suspend fun delete(model: DynamicCrudModel, id: Long): Boolean = delete(model, listOf(id))

    suspend fun delete(model: DynamicCrudModel, ids: List<Long>): Boolean = io {
        if (ids.isEmpty()) return@io true
        val scope = model.scope(callContextProvider.current.visitTenantId)
        val placeholders = ids.joinToString(",") { "?" }
        val active = model.activeScope()
        val mutation = model.deleteMutation(callContextProvider.current.userId)
        val sql = if (mutation.assignments.isEmpty()) {
            "DELETE FROM ${model.tableName.sqlName()} WHERE ${model.idColumn.dbColumn.sqlName()} IN ($placeholders)" +
                scope.sql + active.sql
        } else {
            "UPDATE ${model.tableName.sqlName()} SET ${mutation.assignments.joinToString(",")} " +
                "WHERE ${model.idColumn.dbColumn.sqlName()} IN ($placeholders)${scope.sql}${active.sql}"
        }
        dataConnection().use { connection ->
            connection.prepareStatement(sql).use { statement ->
                var index = 1
                mutation.values.forEach { value -> statement.setObject(index++, value) }
                ids.forEach { id -> statement.setLong(index++, id) }
                index = statement.bind(scope.values, index)
                statement.bind(active.values, index)
                statement.executeUpdate() > 0
            }
        }
    }

    suspend fun find(model: DynamicCrudModel, id: Long): Map<String, Any?>? = io { findBlocking(model, id) }

    suspend fun page(
        model: DynamicCrudModel,
        pageNo: Int,
        pageSize: Int,
        parameters: Map<String, List<String>>,
    ): PageResult<Map<String, Any?>> = io {
        require(pageNo > 0) { "pageNo 必须大于 0" }
        require(pageSize == -1 || pageSize in 1..MAX_PAGE_SIZE) { "pageSize 必须为 -1 或 1..$MAX_PAGE_SIZE" }
        val query = model.query(parameters, callContextProvider.current.visitTenantId)
        dataConnection().use { connection ->
            val total = connection.count(model, query)
            val rows = connection.select(model, query, pageNo, pageSize, objectMapper)
            PageResult(rows, total)
        }
    }

    suspend fun list(
        model: DynamicCrudModel,
        parameters: Map<String, List<String>>,
    ): List<Map<String, Any?>> = io {
        val query = model.query(parameters, callContextProvider.current.visitTenantId)
        dataConnection().use { connection -> connection.select(model, query, 1, -1, objectMapper) }
    }

    suspend fun listByCondition(model: DynamicCrudModel, input: ObjectNode): List<Map<String, Any?>> = io {
        val query = model.bodyQuery(input, callContextProvider.current.visitTenantId)
        dataConnection().use { connection -> connection.select(model, query, 1, -1, objectMapper) }
    }

    private fun findBlocking(model: DynamicCrudModel, id: Long): Map<String, Any?>? {
        val scope = model.scope(callContextProvider.current.visitTenantId) + model.activeScope()
        val sql = "SELECT ${model.selectColumns()} FROM ${model.tableName.sqlName()} " +
            "WHERE ${model.idColumn.dbColumn.sqlName()} = ?${scope.sql}"
        return dataConnection().use { connection ->
            connection.prepareStatement(sql).use { statement ->
                statement.setLong(1, id)
                statement.bind(scope.values, 2)
                statement.executeQuery().use { rows -> if (rows.next()) rows.toRecord(model, objectMapper) else null }
            }
        }
    }

    private fun DynamicCrudModel.createValues(
        input: ObjectNode,
        suppliedId: Long?,
    ): LinkedHashMap<DynamicColumn, Any?> {
        validateInput(input, create = true)
        val now = LocalDateTime.now()
        val context = callContextProvider.current
        return columns.associateWithTo(linkedMapOf()) { column ->
            when (column.propertyName) {
                "id" -> suppliedId ?: idGenerator.generate(null)
                "createTime" -> now
                "updateTime" -> null
                "creator", "updater" -> context.userId
                "tenantId" -> context.visitTenantId
                "version" -> 0
                else -> input[column.propertyName]?.takeUnless(JsonNode::isNull)?.let { column.convert(it, objectMapper) }
                    ?: column.defaultValue?.let(column::convertText)
                    ?: null.also {
                        if (column.required) throw ValidationException("字段 ${column.propertyName} 不能为空")
                    }
            }
        }
    }

    private fun DynamicCrudModel.updateValues(input: ObjectNode): LinkedHashMap<DynamicColumn, Any?> {
        validateInput(input, create = false)
        val context = callContextProvider.current
        val values = linkedMapOf<DynamicColumn, Any?>()
        columns.filter { column -> input.has(column.propertyName) && column.propertyName !in SYSTEM_PROPERTIES }
            .forEach { column ->
                val node = input[column.propertyName]
                val value = node?.takeUnless(JsonNode::isNull)?.let { column.convert(it, objectMapper) }
                if (value == null && column.required) throw ValidationException("字段 ${column.propertyName} 不能为空")
                values[column] = value
            }
        columnsByProperty["updateTime"]?.let { values[it] = LocalDateTime.now() }
        columnsByProperty["updater"]?.let { values[it] = context.userId }
        if (values.isEmpty() && versionColumn == null) throw ValidationException("没有可更新字段")
        return values
    }

    private fun DynamicCrudModel.validateInput(input: ObjectNode, create: Boolean) {
        val unknown = input.properties().map(Map.Entry<String, JsonNode>::key).filterNot(columnsByProperty::containsKey)
        if (unknown.isNotEmpty()) throw ValidationException("模型 $modelCode 不存在字段: ${unknown.sorted().joinToString()}")
        input.properties().forEach { (name, _) ->
            val column = columnsByProperty.getValue(name)
            val writable = if (create) column.createWritable else column.updateWritable
            if (name in SYSTEM_PROPERTIES && name != "id" || !writable && name != "id") {
                throw ValidationException("字段 $name 不允许${if (create) "创建" else "更新"}写入")
            }
        }
    }

    private fun ObjectNode.requiredId(model: DynamicCrudModel): Long =
        get(model.idColumn.propertyName)?.takeUnless(JsonNode::isNull)?.asString()?.toLongOrNull()
            ?: throw ValidationException("字段 ${model.idColumn.propertyName} 不能为空")

    private fun dataConnection(): Connection = dataSource.connection.apply { schema = DATA_SCHEMA }

    private suspend fun <T> io(block: () -> T): T = withContext(Dispatchers.IO) { block() }

    private companion object {
        const val MAX_PAGE_SIZE = 1_000
        const val DATA_SCHEMA = "public"
        val SYSTEM_PROPERTIES = setOf(
            "id", "createTime", "updateTime", "creator", "updater", "tenantId", "version", "deleted", "deletedTime",
        )
    }
}

private fun ObjectNode.without(name: String): ObjectNode = deepCopy().apply { remove(name) }

private fun Connection.count(model: DynamicCrudModel, query: DynamicQuery): Long {
    val sql = "SELECT count(*) FROM ${model.tableName.sqlName()} WHERE TRUE${query.where.sql}"
    return prepareStatement(sql).use { statement ->
        statement.bind(query.where.values)
        statement.executeQuery().use { rows -> rows.next(); rows.getLong(1) }
    }
}

private fun Connection.select(
    model: DynamicCrudModel,
    query: DynamicQuery,
    pageNo: Int,
    pageSize: Int,
    objectMapper: ObjectMapper,
): List<Map<String, Any?>> {
    val pagination = if (pageSize == -1) "" else " LIMIT ? OFFSET ?"
    val sql = "SELECT ${model.selectColumns()} FROM ${model.tableName.sqlName()} " +
        "WHERE TRUE${query.where.sql}${query.orderSql}$pagination"
    return prepareStatement(sql).use { statement ->
        var index = statement.bind(query.where.values)
        if (pageSize != -1) {
            statement.setInt(index++, pageSize)
            statement.setLong(index, (pageNo - 1L) * pageSize)
        }
        statement.executeQuery().use { rows -> buildList { while (rows.next()) add(rows.toRecord(model, objectMapper)) } }
    }
}

private fun DynamicCrudModel.selectColumns(): String = columns.filter(DynamicColumn::responseVisible)
    .joinToString(",") { column -> column.dbColumn.sqlName() }

private fun ResultSet.toRecord(model: DynamicCrudModel, objectMapper: ObjectMapper): Map<String, Any?> = model.columns
    .filter(DynamicColumn::responseVisible)
    .associate { column -> column.propertyName to column.read(this, objectMapper) }

private fun DynamicColumn.read(rows: ResultSet, objectMapper: ObjectMapper): Any? {
    val value = rows.getObject(dbColumn) ?: return null
    if (serialized) return runCatching { objectMapper.readTree(value.toString()) }
        .getOrDefault(value.toString())
    return when (value) {
        is Timestamp -> value.toLocalDateTime()
        is Date -> value.toLocalDate()
        else -> value
    }
}

private fun DynamicColumn.placeholder(): String = if (serialized) "CAST(? AS JSONB)" else "?"

private fun PreparedStatement.bind(values: Collection<Any?>, startIndex: Int = 1): Int {
    var index = startIndex
    values.forEach { value -> setObject(index++, value) }
    return index
}

private fun String.sqlName(): String {
    require(SQL_IDENTIFIER.matches(this)) { "SQL 标识不合法: $this" }
    return "\"$this\""
}

private fun DynamicColumn.convert(node: JsonNode, mapper: ObjectMapper): Any = if (serialized) {
    mapper.writeValueAsString(node)
} else {
    when (kotlinType.substringAfterLast('.').removeSuffix("?").lowercase()) {
        "string", "text" -> node.asString()
        "long" -> node.asLong()
        "int", "integer", "short", "byte" -> node.asInt()
        "double", "float" -> node.asDouble()
        "bigdecimal", "decimal" -> node.decimalValue()
        "boolean", "bool" -> node.booleanValue()
        "localdate" -> LocalDate.parse(node.asString())
        "localdatetime" -> node.asString().toLocalDateTime()
        "instant" -> Instant.parse(node.asString())
        "offsetdatetime" -> OffsetDateTime.parse(node.asString())
        "uuid" -> UUID.fromString(node.asString())
        else -> node.asString()
    }
}

private fun DynamicColumn.convertText(value: String): Any = when (kotlinType.substringAfterLast('.').lowercase()) {
    "long" -> value.toLong()
    "int", "integer", "short", "byte" -> value.toInt()
    "double", "float" -> value.toDouble()
    "bigdecimal", "decimal" -> BigDecimal(value)
    "boolean", "bool" -> value.toBooleanStrict()
    "localdate" -> LocalDate.parse(value)
    "localdatetime" -> value.toLocalDateTime()
    else -> value
}

private fun String.toLocalDateTime(): LocalDateTime = runCatching { LocalDateTime.parse(this) }
    .getOrElse { LocalDateTime.parse(this, REST_DATE_TIME) }

private val SQL_IDENTIFIER = Regex("[a-z][a-z0-9_]*")
private val REST_DATE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
