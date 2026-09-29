package site.addzero.ddl.compiler

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.ddlgenerator.core.diff.AddColumn
import site.addzero.ddlgenerator.core.diff.CreateTable
import site.addzero.ddlgenerator.core.model.AutoDdlColumn
import site.addzero.ddlgenerator.core.model.AutoDdlLogicalType
import site.addzero.ddlgenerator.core.model.AutoDdlSchema
import site.addzero.ddlgenerator.core.model.AutoDdlTable
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager
import java.util.Properties

class SqliteSchemaDiffTest {
    @Test
    fun `所有支持的存储类型建库后再次比对为空`() {
        val columns = AutoDdlLogicalType.entries.filter { it != AutoDdlLogicalType.UNKNOWN }.map { type ->
            AutoDdlColumn("value_${type.name.lowercase()}", type, length = 64, precision = 19, scale = 2, comment = "注释")
        }
        val table = AutoDdlTable("sample", listOf(id()) + columns, comment = "表注释")
        DriverManager.getConnection("jdbc:sqlite::memory:").use { connection ->
            connection.createStatement().use { statement ->
                SqliteDdlRenderer.render(CreateTable(table)).forEach(statement::execute)
            }
            assertTrue(SqliteSchemaDiff.plan(connection, AutoDdlSchema(listOf(table))).isEmpty())
        }
    }

    @Test
    fun `只读比对产生安全加列并保留未建模数据`(@TempDir directory: Path) {
        val file = directory.resolve("schema.db")
        val url = "jdbc:sqlite:$file"
        val original = AutoDdlTable("sample", listOf(id(), AutoDdlColumn("title", AutoDdlLogicalType.STRING, length = 40)))
        DriverManager.getConnection(url).use { connection ->
            connection.createStatement().use { statement ->
                SqliteDdlRenderer.render(CreateTable(original)).forEach(statement::execute)
                statement.execute("ALTER TABLE sample ADD COLUMN custom TEXT")
                statement.execute("CREATE TABLE unmanaged (id INTEGER)")
                statement.execute("INSERT INTO sample VALUES (1, 'kept', 'custom-value')")
            }
        }
        val added = AutoDdlColumn("enabled", AutoDdlLogicalType.BOOLEAN, nullable = false, defaultValue = "1")
        val desired = AutoDdlSchema(listOf(original.copy(columns = original.columns + added)))
        val bytes = Files.readAllBytes(file).toList()
        val properties = Properties().apply { setProperty("open_mode", "1") }
        val operations = DriverManager.getConnection(url, properties).use { connection ->
            SqliteSchemaDiff.plan(connection, desired)
        }
        assertEquals(listOf(AddColumn("sample", added)), operations)
        assertEquals(bytes, Files.readAllBytes(file).toList())
        DriverManager.getConnection(url).use { connection ->
            connection.createStatement().use { statement ->
                SqliteDdlRenderer.render(operations).forEach(statement::execute)
                statement.executeQuery("SELECT title, custom, enabled FROM sample WHERE id = 1").use { rows ->
                    assertTrue(rows.next())
                    assertEquals("kept", rows.getString(1))
                    assertEquals("custom-value", rows.getString(2))
                    assertEquals(1, rows.getInt(3))
                }
            }
            assertTrue(SqliteSchemaDiff.plan(connection, desired).isEmpty())
        }
    }

    @Test
    fun `主键默认值空值和存储类型差异不能被期望值掩盖`() {
        val original = AutoDdlTable("sample", listOf(id(), AutoDdlColumn("value", AutoDdlLogicalType.BINARY, defaultValue = "1")))
        val variants = listOf(
            original.copy(columns = listOf(id().copy(primaryKey = false), original.columns[1])),
            original.copy(columns = listOf(id(), original.columns[1].copy(defaultValue = "'1'"))),
            original.copy(columns = listOf(id(), original.columns[1].copy(nullable = false))),
            original.copy(columns = listOf(id(), original.columns[1].copy(logicalType = AutoDdlLogicalType.TEXT))),
            original.copy(columns = original.columns + AutoDdlColumn("required", AutoDdlLogicalType.TEXT, nullable = false)),
        )
        DriverManager.getConnection("jdbc:sqlite::memory:").use { connection ->
            connection.createStatement().use { statement ->
                SqliteDdlRenderer.render(CreateTable(original)).forEach(statement::execute)
            }
            variants.forEach { desired ->
                assertThrows(IllegalArgumentException::class.java) { SqliteSchemaDiff.plan(connection, AutoDdlSchema(listOf(desired))) }
            }
        }
    }

    @Test
    fun `真实自增属性不受默认值字符串干扰且自增变化被拒绝`() {
        val original = AutoDdlTable("sample", listOf(id(), AutoDdlColumn("note", AutoDdlLogicalType.TEXT, defaultValue = "'AUTOINCREMENT'")))
        DriverManager.getConnection("jdbc:sqlite::memory:").use { connection ->
            connection.createStatement().use { statement ->
                SqliteDdlRenderer.render(CreateTable(original)).forEach(statement::execute)
            }
            assertTrue(SqliteSchemaDiff.plan(connection, AutoDdlSchema(listOf(original))).isEmpty())
            val altered = original.copy(columns = listOf(id().copy(autoIncrement = true), original.columns[1]))
            assertThrows(IllegalArgumentException::class.java) { SqliteSchemaDiff.plan(connection, AutoDdlSchema(listOf(altered))) }
        }
    }

    @Test
    fun `联合主键顺序与生成列不能静默改变`() {
        DriverManager.getConnection("jdbc:sqlite::memory:").use { connection ->
            connection.createStatement().use { statement ->
                statement.execute("CREATE TABLE pair (left_id INTEGER NOT NULL, right_id INTEGER NOT NULL, PRIMARY KEY(right_id, left_id))")
                statement.execute("CREATE TABLE calculated (id INTEGER NOT NULL PRIMARY KEY, value INTEGER GENERATED ALWAYS AS (id + 1))")
            }
            val pair = AutoDdlTable("pair", listOf(id().copy(name = "left_id"), id().copy(name = "right_id")))
            val calculated = AutoDdlTable("calculated", listOf(id(), AutoDdlColumn("value", AutoDdlLogicalType.INT64)))
            listOf(pair, calculated).forEach { table ->
                assertThrows(IllegalArgumentException::class.java) { SqliteSchemaDiff.plan(connection, AutoDdlSchema(listOf(table))) }
            }
        }
    }

    @Test
    fun `同名视图不能当成缺失表而空库能生成建表`() {
        val table = AutoDdlTable("sample", listOf(id()))
        DriverManager.getConnection("jdbc:sqlite::memory:").use { connection ->
            assertEquals(listOf(CreateTable(table)), SqliteSchemaDiff.plan(connection, AutoDdlSchema(listOf(table))))
            connection.createStatement().use { it.execute("CREATE VIEW sample AS SELECT 1 AS id") }
            assertThrows(IllegalArgumentException::class.java) { SqliteSchemaDiff.plan(connection, AutoDdlSchema(listOf(table))) }
        }
    }

    private fun id() = AutoDdlColumn("id", AutoDdlLogicalType.INT64, nullable = false, primaryKey = true)
}
