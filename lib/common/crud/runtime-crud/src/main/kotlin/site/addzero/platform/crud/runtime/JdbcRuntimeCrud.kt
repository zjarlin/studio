package site.addzero.platform.crud.runtime

import com.zaxxer.hikari.HikariDataSource
import java.sql.Connection
import java.sql.SQLException
import java.sql.Types
import java.util.UUID
import org.koin.core.annotation.Single
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode
import site.addzero.platform.core.*

// 运行期 CRUD：直接依赖 HikariDataSource，让 Koin 按精确类型解析连接池。
@Single
class JdbcRuntimeCrud(private val dataSource: HikariDataSource, private val store: RuntimeResourceStore, private val mapper: ObjectMapper) {
    private fun allowed(resource: Resource, context: CallContext, operation: String): Boolean {
        val principal = context.principal ?: throw AuthenticationException()
        val permission = resource.definition.path("permissions").path(operation).stringValue()
        if (permission.isBlank()) { return false }
        return "*:*" in principal.permissions || "super_admin" in principal.roles || permission in principal.permissions
    }

    private fun resource(code: String, context: CallContext, operation: String): Resource {
        if (context.principal == null) { throw AuthenticationException() }
        val resource = Resource(store.get(code))
        if (!allowed(resource, context, operation)) { throw AuthorizationException() }
        if (resource.tenant != null && context.visitTenantId == null) { throw AuthorizationException("缺少租户上下文") }
        return resource
    }

    fun resources(context: CallContext): List<Map<String, String>> {
        if (context.principal == null) { throw AuthenticationException() }
        return store.list().map { Resource(it) }.filter { allowed(it, context, "read") }.map {
            mapOf("code" to it.code, "label" to it.definition.path("option").path("title").stringValue().ifEmpty { it.code })
        }
    }

    fun metadata(code: String, context: CallContext): ObjectNode {
        val resource = resource(code, context, "read")
        val result = mapper.createObjectNode()
        result.put("code", resource.code)
        val option = resource.definition.path("option").deepCopy() as ObjectNode
        option.put("rowKey", resource.id)
        option.path("column").forEach { (it as ObjectNode).remove("storage") }
        // 登记侧的 storage 写入标志要翻译成 Avue 自己的开关：浏览器拿不到 storage（已剥离），
        // 若不在这里翻译，新增/编辑表单会把只读列一并放出来并随表单提交。
        resource.fields.forEach { field ->
            val column = option.path("column").firstOrNull { it.path("prop").stringValue() == field.prop } as? ObjectNode ?: return@forEach
            if (!field.create) { column.put("addDisabled", true) }
            if (!field.update) { column.put("editDisabled", true) }
        }
        result.set("option", option)
        val permissions = result.putObject("permissions")
        listOf("read", "create", "update", "delete").forEach { permissions.put(it, allowed(resource, context, it)) }
        return result
    }

    fun page(code: String, context: CallContext, query: Map<String, String>): Map<String, Any> {
        val resource = resource(code, context, "read")
        val pageNo = query["pageNo"]?.toIntOrNull() ?: if (query.containsKey("pageNo")) { throw ValidationException("pageNo 非法") } else { 1 }
        val size = query["pageSize"]?.toIntOrNull() ?: if (query.containsKey("pageSize")) { throw ValidationException("pageSize 非法") } else { 10 }
        if (pageNo < 1 || size !in 1..200) { throw ValidationException("分页范围非法") }
        val conditions = mutableListOf<String>()
        val values = mutableListOf<Any?>()
        tenant(resource, context, conditions, values)
        query.filterKeys { it !in setOf("pageNo", "pageSize", "orderBy", "orderDirection") && !it.startsWith("$") }.forEach { (prop, value) ->
            val field = resource.fields.find { it.prop == prop } ?: throw ValidationException("未登记查询字段")
            conditions += "${identifier(field.column)} = ?"
            values += value(field, mapper.valueToTree(value))
        }
        val order = resource.fields.find { it.prop == (query["orderBy"] ?: resource.id) } ?: throw ValidationException("排序字段非法")
        val direction = (query["orderDirection"] ?: "asc").lowercase()
        if (direction !in setOf("asc", "desc")) { throw ValidationException("排序方向非法") }
        val where = where(conditions)
        return transaction { connection ->
            val total = connection.prepareStatement("SELECT COUNT(*) FROM ${identifier(resource.table)}$where").use {
                bind(it, values)
                it.executeQuery().use { rows -> rows.next(); rows.getLong(1) }
            }
            val sql = "SELECT ${projection(resource)} FROM ${identifier(resource.table)}$where ORDER BY ${identifier(order.column)} $direction LIMIT ? OFFSET ?"
            val list = select(connection, resource, sql, values + size + ((pageNo.toLong() - 1) * size))
            mapOf("list" to list, "total" to total)
        }
    }

    fun create(code: String, context: CallContext, input: ObjectNode): ObjectNode {
        val resource = resource(code, context, "create")
        val fields = writable(resource, input, true).toMutableList()
        val values = fields.map { value(it, input.path(it.prop)) }.toMutableList()
        if (fields.none { it.prop == resource.id } && resource.idField.type == "string") {
            fields += resource.idField
            values += UUID.randomUUID().toString()
        }
        val columns = fields.map { identifier(it.column) }.toMutableList()
        resource.tenant?.let { columns += identifier(it); values += context.visitTenantId }
        val insert = if (columns.isEmpty()) { "DEFAULT VALUES" } else { "(${columns.joinToString()}) VALUES (${columns.joinToString { "?" }})" }
        return transaction { connection ->
            val sql = "INSERT INTO ${identifier(resource.table)} $insert RETURNING ${projection(resource)}"
            select(connection, resource, sql, values).single()
        }
    }

    fun update(code: String, context: CallContext, input: ObjectNode): ObjectNode {
        val resource = resource(code, context, "update")
        if (!input.hasNonNull(resource.id)) { throw ValidationException("缺少主键") }
        val fields = writable(resource, input, false).filter { it.prop != resource.id }
        if (fields.isEmpty()) { throw ValidationException("没有可更新字段") }
        val conditions = mutableListOf("${identifier(resource.idField.column)} = ?")
        val values = fields.map { value(it, input.path(it.prop)) }.toMutableList()
        values += value(resource.idField, input.path(resource.id))
        tenant(resource, context, conditions, values)
        val sql = "UPDATE ${identifier(resource.table)} SET ${fields.joinToString { "${identifier(it.column)} = ?" }}${where(conditions)} RETURNING ${projection(resource)}"
        return transaction { connection -> select(connection, resource, sql, values).singleOrNull() ?: throw NotFoundException() }
    }

    fun delete(code: String, context: CallContext, id: String): Boolean {
        val resource = resource(code, context, "delete")
        val conditions = mutableListOf("${identifier(resource.idField.column)} = ?")
        val values = mutableListOf(value(resource.idField, mapper.valueToTree(id)))
        tenant(resource, context, conditions, values)
        return transaction { connection ->
            connection.prepareStatement("DELETE FROM ${identifier(resource.table)}${where(conditions)}").use {
                bind(it, values)
                if (it.executeUpdate() == 0) { throw NotFoundException() }
                true
            }
        }
    }

    // 只读列（create/update=false）随表单一起提交时**忽略**而不是报错：元数据里的 storage 已剥离，
    // 浏览器无从判断哪一列只读，Avue 又是整表单提交（编辑弹窗必然带上 createTime 这类列）。
    // 拒绝会让「有只读列的资源一律无法编辑」；忽略既保住安全边界，又与 editDisabled 的语义一致。
    // 未登记的 prop 仍然拒绝 —— 那是列注入，不是只读字段。
    private fun writable(resource: Resource, input: ObjectNode, create: Boolean): List<Field> {
        val result = mutableListOf<Field>()
        input.properties().forEach { (prop, _) ->
            if (!prop.startsWith("$")) {
                val field = resource.fields.find { it.prop == prop } ?: throw ValidationException("未登记写入字段")
                if (if (create) { field.create } else { field.update || prop == resource.id }) { result += field }
            }
        }
        return result
    }

    private fun value(field: Field, node: JsonNode): Any? {
        if (node.isNull) {
            if (!field.nullable) { throw ValidationException("${field.prop} 不可为空") }
            return null
        }
        return when (field.type) {
            "long" -> node.stringValue().toLongOrNull() ?: throw ValidationException("${field.prop} 必须是整数")
            "decimal" -> node.stringValue().toBigDecimalOrNull() ?: throw ValidationException("${field.prop} 必须是数字")
            "boolean" -> when (node.stringValue()) { "true" -> true; "false" -> false; else -> throw ValidationException("${field.prop} 必须是布尔值") }
            "json" -> mapper.writeValueAsString(clean(node))
            else -> {
                if (node.toString().firstOrNull() != 34.toChar()) { throw ValidationException("${field.prop} 必须是字符串") }
                node.stringValue()
            }
        }
    }

    private fun clean(node: JsonNode): JsonNode {
        if (node.isObject) {
            val result = mapper.createObjectNode()
            node.properties().filterNot { it.key.startsWith("$") }.forEach { result.set(it.key, clean(it.value)) }
            return result
        }
        if (node.isArray) {
            val result = mapper.createArrayNode()
            node.forEach { result.add(clean(it)) }
            return result
        }
        return node
    }

    private fun tenant(resource: Resource, context: CallContext, conditions: MutableList<String>, values: MutableList<Any?>) {
        resource.tenant?.let { conditions += "${identifier(it)} = ?"; values += context.visitTenantId }
    }

    private fun where(conditions: List<String>) = if (conditions.isEmpty()) { "" } else { " WHERE ${conditions.joinToString(" AND ")}" }
    private fun projection(resource: Resource) = resource.fields.joinToString { identifier(it.column) }
    private fun bind(statement: java.sql.PreparedStatement, values: List<Any?>) {
        values.forEachIndexed { index, value ->
            if (value is String) { statement.setObject(index + 1, value, Types.OTHER) } else { statement.setObject(index + 1, value) }
        }
    }

    private fun select(connection: Connection, resource: Resource, sql: String, values: List<Any?>): List<ObjectNode> = connection.prepareStatement(sql).use {
        bind(it, values)
        it.executeQuery().use { rows ->
            buildList {
                while (rows.next()) {
                    val row = mapper.createObjectNode()
                    resource.fields.forEachIndexed { index, field ->
                        val raw = rows.getObject(index + 1)
                        when {
                            raw == null -> row.putNull(field.prop)
                            field.type == "json" -> row.set(field.prop, mapper.readTree(raw.toString()))
                            field.type == "long" -> row.put(field.prop, raw.toString())
                            field.type == "boolean" -> row.put(field.prop, rows.getBoolean(index + 1))
                            field.type == "decimal" -> row.put(field.prop, rows.getBigDecimal(index + 1))
                            else -> row.put(field.prop, raw.toString())
                        }
                    }
                    add(row)
                }
            }
        }
    }

    private fun <T> transaction(block: (Connection) -> T): T = dataSource.connection.use { connection ->
        requireDialect(connection.metaData.databaseProductName)
        connection.autoCommit = false
        try {
            val result = block(connection)
            connection.commit()
            result
        } catch (error: Exception) {
            connection.rollback()
            if (error is SQLException) {
                val conflict = error.sqlState?.startsWith("23") == true || error.errorCode == 19
                throw BusinessException(if (conflict) { 409 } else { 400 }, if (conflict) { "数据约束冲突" } else { "数据库拒绝该操作" })
            }
            throw error
        }
    }
}
