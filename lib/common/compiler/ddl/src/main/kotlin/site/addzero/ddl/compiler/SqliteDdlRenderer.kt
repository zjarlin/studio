package site.addzero.ddl.compiler

import site.addzero.ddlgenerator.core.dialect.AbstractSqlDialect
import site.addzero.ddlgenerator.core.dialect.AutoDdlRenderContext
import site.addzero.ddlgenerator.core.diff.AddColumn
import site.addzero.ddlgenerator.core.diff.AddComment
import site.addzero.ddlgenerator.core.diff.AutoDdlOperation
import site.addzero.ddlgenerator.core.diff.CreateIndex
import site.addzero.ddlgenerator.core.diff.CreateTable
import site.addzero.ddlgenerator.core.model.AutoDdlColumn
import site.addzero.ddlgenerator.core.model.AutoDdlIndexType
import site.addzero.ddlgenerator.core.model.AutoDdlLogicalType
import site.addzero.ddlgenerator.core.model.AutoDdlTable
import site.addzero.util.db.DatabaseType

/** 保留结构规划器，修正当前已发布 SQLite 方言的联合主键及静默丢弃 ALTER 行为。 */
object SqliteDdlRenderer : AbstractSqlDialect(DatabaseType.SQLITE) {
    override fun render(operation: AutoDdlOperation, context: AutoDdlRenderContext): List<String> {
        when (operation) {
            is CreateTable -> {
                identifier(operation.table.name)
                operation.table.columns.forEach { validateColumn(it) }
                require(operation.table.columns.isNotEmpty()) { "SQLite 表不能为空: ${operation.table.name}" }
                require(operation.table.foreignKeys.isEmpty()) {
                    "SQLite 外键须使用显式迁移维护: ${operation.table.name}"
                }
                require(operation.table.columns.none { it.autoIncrement } ||
                    operation.table.primaryKeyColumnNames.size == 1
                ) { "SQLite AUTOINCREMENT 只支持单列整数主键" }
            }
            is AddColumn -> {
                identifier(operation.tableName)
                validateColumn(operation.column)
                val column = operation.column
                require(!column.primaryKey && !column.autoIncrement) { "SQLite 不能直接追加主键列" }
                val default = column.defaultValue?.trim()
                require(default == null || CONSTANT_DEFAULT.matches(default)) {
                    "SQLite ADD COLUMN 只接受常量默认值: ${column.name}"
                }
                require(column.nullable || default != null && !default.equals("NULL", ignoreCase = true)) {
                    "SQLite 追加非空列需要非空默认值: ${column.name}"
                }
            }
            is CreateIndex -> {
                identifier(operation.tableName)
                identifier(operation.index.name)
                operation.index.columnNames.forEach(::identifier)
                require(operation.index.type != AutoDdlIndexType.FULLTEXT) { "SQLite 全文索引需要显式 FTS 迁移" }
            }
            is AddComment -> return emptyList()
            else -> error("SQLite 结构变更需要显式数据迁移，不能自动省略: $operation")
        }
        return super.render(operation, context)
    }

    override fun renderCreateTable(table: AutoDdlTable): String {
        val autoIncrement = table.columns.singleOrNull { it.autoIncrement }
        if (autoIncrement == null) return super.renderCreateTable(table)
        val body = table.columns.joinToString(",\n") { column ->
            if (column == autoIncrement) {
                "  ${quoteIdentifier(column.name)} INTEGER PRIMARY KEY AUTOINCREMENT"
            } else "  ${renderColumnDefinition(column)}"
        }
        return "CREATE TABLE ${quoteIdentifier(table.name)} (\n$body\n)"
    }

    override fun columnType(column: AutoDdlColumn): String = when (column.logicalType) {
        AutoDdlLogicalType.BOOLEAN, AutoDdlLogicalType.INT8, AutoDdlLogicalType.INT16,
        AutoDdlLogicalType.INT32, AutoDdlLogicalType.INT64, AutoDdlLogicalType.DURATION -> "INTEGER"
        AutoDdlLogicalType.FLOAT32, AutoDdlLogicalType.FLOAT64 -> "REAL"
        // JDBC setTimestamp 使用数值存储；TEXT affinity 会导致 getTimestamp 尝试解析数字字符串。
        AutoDdlLogicalType.DATE -> "DATE"
        AutoDdlLogicalType.TIME -> "TIME"
        AutoDdlLogicalType.DATETIME, AutoDdlLogicalType.DATETIME_TZ, AutoDdlLogicalType.TIMESTAMP -> "TIMESTAMP"
        AutoDdlLogicalType.DECIMAL, AutoDdlLogicalType.BIG_INTEGER -> "NUMERIC"
        AutoDdlLogicalType.BINARY -> "BLOB"
        AutoDdlLogicalType.UNKNOWN -> error("SQLite 列缺少已知存储类型: ${column.name}")
        else -> "TEXT"
    }

    private fun validateColumn(column: AutoDdlColumn) {
        identifier(column.name)
        columnType(column)
        require(column.sequenceName == null) { "SQLite 不支持 sequence: ${column.name}" }
        require(!column.autoIncrement || column.primaryKey && columnType(column) == "INTEGER" && column.defaultValue == null) {
            "SQLite AUTOINCREMENT 需要无默认值的整数主键: ${column.name}"
        }
    }

    private fun identifier(value: String) {
        require(IDENTIFIER.matches(value)) { "SQLite 结构标识符不合法: $value" }
    }

    private val IDENTIFIER = Regex("[A-Za-z_][A-Za-z0-9_]*")
    private val CONSTANT_DEFAULT = Regex("NULL|TRUE|FALSE|[-+]?\\d+(?:\\.\\d+)?|'(?:[^']|'')*'", RegexOption.IGNORE_CASE)
}
