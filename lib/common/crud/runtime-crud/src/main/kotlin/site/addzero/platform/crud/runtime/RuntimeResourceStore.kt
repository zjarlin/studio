package site.addzero.platform.crud.runtime

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode
import site.addzero.platform.core.NotFoundException
import site.addzero.platform.core.ValidationException

internal fun JsonNode.textOr(default: String): String = if (isMissingNode || isNull) { default } else { stringValue() }

internal fun JsonNode.booleanOr(default: Boolean): Boolean = if (isMissingNode || isNull) { default } else { booleanValue() }

internal fun identifier(value: String): String {
    if (!Regex("[A-Za-z_][A-Za-z0-9_]*").matches(value)) {
        throw ValidationException("非法标识符")
    }
    return "\"$value\""
}

// 资源登记表读写：直接依赖 HikariDataSource，让 Koin 按精确类型解析连接池。
@Single
class RuntimeResourceStore(private val dataSource: HikariDataSource, private val mapper: ObjectMapper) {
    fun initialize() {
        dataSource.connection.use { connection ->
            requireDialect(connection.metaData.databaseProductName)
            connection.createStatement().use { it.execute("CREATE TABLE IF NOT EXISTS runtime_resource (code VARCHAR(255) PRIMARY KEY, definition TEXT NOT NULL)") }
        }
    }

    fun save(definition: ObjectNode) {
        Resource(definition)
        val code = definition.path("code").stringValue()
        dataSource.connection.use { connection ->
            requireDialect(connection.metaData.databaseProductName)
            connection.prepareStatement("INSERT INTO runtime_resource(code, definition) VALUES (?, ?) ON CONFLICT(code) DO UPDATE SET definition=excluded.definition").use {
                it.setString(1, code)
                it.setString(2, mapper.writeValueAsString(definition))
                it.executeUpdate()
            }
        }
    }

    fun get(code: String): ObjectNode = dataSource.connection.use { connection ->
        connection.prepareStatement("SELECT definition FROM runtime_resource WHERE code=?").use {
            it.setString(1, code)
            it.executeQuery().use { rows ->
                if (!rows.next()) { throw NotFoundException("资源不存在") }
                mapper.readTree(rows.getString(1)) as ObjectNode
            }
        }
    }

    fun list(): List<ObjectNode> = dataSource.connection.use { connection ->
        connection.prepareStatement("SELECT definition FROM runtime_resource ORDER BY code").use {
            it.executeQuery().use { rows ->
                buildList { while (rows.next()) { add(mapper.readTree(rows.getString(1)) as ObjectNode) } }
            }
        }
    }
}

internal fun requireDialect(name: String) {
    if (name != "PostgreSQL" && name != "SQLite") { throw ValidationException("仅支持 PostgreSQL 和 SQLite") }
}

internal data class Field(val prop: String, val column: String, val type: String, val nullable: Boolean, val create: Boolean, val update: Boolean)

internal class Resource(val definition: ObjectNode) {
    val code = definition.path("code").stringValue()
    val table = definition.path("table").stringValue()
    val id = definition.path("id").stringValue().ifEmpty { "id" }
    val tenant = definition.path("tenantColumn").takeUnless { it.isMissingNode || it.isNull }?.stringValue()
    val fields: List<Field> = definition.path("option").path("column").toList().map { node ->
        val storage = node.path("storage")
        val inferred = when (node.path("type").stringValue()) {
            "number" -> "decimal"
            "switch" -> "boolean"
            "dynamic", "checkbox" -> "json"
            "datetime", "date", "time" -> "datetime"
            else -> "string"
        }
        val prop = node.path("prop").stringValue()
        Field(prop, storage.path("column").textOr(prop), storage.path("type").textOr(inferred), storage.path("nullable").booleanOr(true), storage.path("create").booleanOr(true), storage.path("update").booleanOr(true))
    }
    val idField: Field
    init {
        identifier(code)
        identifier(table)
        identifier(id)
        tenant?.let { identifier(it) }
        if (fields.isEmpty()) { throw ValidationException("option.column 不能为空") }
        fields.forEach {
            identifier(it.prop)
            identifier(it.column)
            if (it.type !in setOf("string", "long", "decimal", "boolean", "json", "datetime")) { throw ValidationException("不支持的字段类型") }
        }
        if (fields.map { it.prop }.distinct().size != fields.size || fields.map { it.column }.distinct().size != fields.size) { throw ValidationException("字段重复") }
        idField = fields.find { it.prop == id } ?: throw ValidationException("主键必须登记在 option.column")
        if (idField.type !in setOf("string", "long")) { throw ValidationException("主键类型必须是 string 或 long") }
        if (fields.any { it.column == tenant }) { throw ValidationException("租户列不能登记为用户字段") }
    }
}
