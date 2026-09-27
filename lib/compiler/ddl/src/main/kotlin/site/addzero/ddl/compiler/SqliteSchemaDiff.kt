package site.addzero.ddl.compiler

import site.addzero.ddlgenerator.core.diff.AutoDdlOperation
import site.addzero.ddlgenerator.core.diff.CreateTable
import site.addzero.ddlgenerator.core.diff.SchemaDiffPlanner
import site.addzero.ddlgenerator.core.model.AutoDdlSchema
import site.addzero.ddlgenerator.core.model.AutoDdlTable
import site.addzero.ddlgenerator.core.options.AutoDdlDiffOptions
import site.addzero.ddlgenerator.core.options.AutoDdlOptions
import java.sql.Connection
import java.sql.DriverManager
import java.util.Locale

/** 只读核对 SQLite 实际结构；已有列必须物理兼容，候选仅包含建表和安全加列。 */
object SqliteSchemaDiff {
    fun plan(connection: Connection, desired: AutoDdlSchema): List<AutoDdlOperation> {
        require(connection.metaData.databaseProductName == "SQLite") { "需要 SQLite 连接" }
        require(desired.sequences.isEmpty()) { "SQLite 不支持 sequence" }
        val actualTables = DriverManager.getConnection("jdbc:sqlite::memory:").use { expected ->
            desired.tables.mapNotNull { table ->
                require(table.indexes.isEmpty() && table.foreignKeys.isEmpty()) {
                    "SQLite 索引和外键变更需要显式迁移: ${table.name}"
                }
                expected.createStatement().use { statement ->
                    SqliteDdlRenderer.render(CreateTable(table)).forEach(statement::execute)
                }
                compatibleTable(connection, expected, table)
            }
        }
        val options = AutoDdlDiffOptions(
            ddlOptions = AutoDdlOptions(
                includeForeignKeys = false, includeIndexes = false,
                includeComments = false, includeSequences = false,
            ),
            allowDestructiveChanges = false,
        )
        val operations = SchemaDiffPlanner.plan(desired, AutoDdlSchema(actualTables), options)
        // 在返回候选前验证所有操作，不能输出只能部分执行的迁移。
        SqliteDdlRenderer.render(operations)
        return operations
    }

    private fun compatibleTable(actual: Connection, expected: Connection, desired: AutoDdlTable): AutoDdlTable? {
        actual.prepareStatement("SELECT type, wr, strict FROM pragma_table_list WHERE schema = 'main' AND name = ? COLLATE NOCASE").use { statement ->
            statement.setString(1, desired.name)
            statement.executeQuery().use { rows ->
                if (!rows.next()) return null
                require(rows.getString("type") == "table" && rows.getInt("wr") == 0 && rows.getInt("strict") == 0) {
                    "SQLite 视图、虚拟表、WITHOUT ROWID 或 STRICT 表需要显式迁移: ${desired.name}"
                }
            }
        }
        val actualColumns = columns(actual, desired.name)
        val expectedColumns = columns(expected, desired.name)
        val actualKeys = actualColumns.entries.filter { it.value.primaryKey > 0 }.sortedBy { it.value.primaryKey }.map { it.key }
        val expectedKeys = expectedColumns.entries.filter { it.value.primaryKey > 0 }.sortedBy { it.value.primaryKey }.map { it.key }
        require(actualKeys == expectedKeys) { "SQLite 主键变更需要显式迁移: ${desired.name}" }
        val presentColumns = desired.columns.filter { column ->
            val name = column.name.lowercase(Locale.ROOT)
            val actualColumn = actualColumns[name] ?: return@filter false
            require(actualColumn == expectedColumns.getValue(name)) {
                "SQLite 已有列结构变更需要显式迁移: ${desired.name}.${column.name}; actual=$actualColumn, expected=${expectedColumns[name]}"
            }
            true
        }
        // 只有核对过实际物理属性的列才可复用 LSI 语义；未建模的列和表保持不动。
        return desired.copy(columns = presentColumns)
    }

    private data class Column(
        val type: String,
        val notNull: Boolean,
        val default: String?,
        val primaryKey: Int,
        val hidden: Int,
        val autoIncrement: Boolean,
    )

    private fun columns(connection: Connection, table: String): Map<String, Column> {
        // ResultSetMetaData 使用 SQLite 原生列元数据，避免扫描 SQL 中的 AUTOINCREMENT 字符串误判。
        val autoIncrement = connection.createStatement().use { statement ->
            statement.executeQuery("SELECT * FROM main.\"$table\" LIMIT 0").use { rows ->
                val metadata = rows.metaData
                (1..metadata.columnCount).associate { index ->
                    metadata.getColumnName(index).lowercase(Locale.ROOT) to metadata.isAutoIncrement(index)
                }
            }
        }
        return connection.prepareStatement("SELECT name, type, \"notnull\", dflt_value, pk, hidden FROM pragma_table_xinfo(?, 'main') ORDER BY cid").use { statement ->
            statement.setString(1, table)
            statement.executeQuery().use { rows ->
                buildMap {
                    while (rows.next()) {
                        val name = rows.getString("name").lowercase(Locale.ROOT)
                        put(name, Column(
                            type = storageType(rows.getString("type")),
                            notNull = rows.getInt("notnull") != 0,
                            default = rows.getString("dflt_value"),
                            primaryKey = rows.getInt("pk"),
                            hidden = rows.getInt("hidden"),
                            autoIncrement = autoIncrement[name] == true,
                        ))
                    }
                }
            }
        }
    }

    private fun storageType(declaration: String): String {
        val type = declaration.trim().uppercase(Locale.ROOT)
        // 日期类型虽属 NUMERIC affinity，JDBC 读写协议仍需保留其声明语义。
        return when {
            type in setOf("DATE", "TIME", "TIMESTAMP", "DATETIME") -> type
            "INT" in type -> "INTEGER"
            listOf("CHAR", "CLOB", "TEXT").any { it in type } -> "TEXT"
            type.isEmpty() || "BLOB" in type -> "BLOB"
            listOf("REAL", "FLOA", "DOUB").any { it in type } -> "REAL"
            else -> "NUMERIC"
        }
    }
}
