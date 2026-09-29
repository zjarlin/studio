package site.addzero.ddl.compiler

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.ddlgenerator.core.diff.AddColumn
import site.addzero.ddlgenerator.core.diff.AlterColumn
import site.addzero.ddlgenerator.core.diff.CreateTable
import site.addzero.ddlgenerator.core.model.AutoDdlColumn
import site.addzero.ddlgenerator.core.model.AutoDdlLogicalType
import site.addzero.ddlgenerator.core.model.AutoDdlTable
import java.nio.file.Path
import java.sql.DriverManager
import java.sql.SQLException
import java.sql.Timestamp

class SqliteDdlRendererTest {
    @Test
    fun `联合主键约束在真实 SQLite 中生效`(@TempDir directory: Path) {
        val table = AutoDdlTable("user_role", listOf(
            AutoDdlColumn("user_id", AutoDdlLogicalType.INT64, nullable = false, primaryKey = true),
            AutoDdlColumn("role_id", AutoDdlLogicalType.INT64, nullable = false, primaryKey = true),
        ))
        DriverManager.getConnection("jdbc:sqlite:${directory.resolve("keys.db")}").use { connection ->
            connection.createStatement().use { statement ->
                SqliteDdlRenderer.render(CreateTable(table)).forEach(statement::execute)
                statement.execute("INSERT INTO user_role VALUES (1, 2), (1, 3), (2, 2)")
                assertThrows(SQLException::class.java) { statement.execute("INSERT INTO user_role VALUES (1, 2)") }
                assertThrows(SQLException::class.java) { statement.execute("INSERT INTO user_role VALUES (NULL, 2)") }
            }
        }
    }

    @Test
    fun `JDBC 时间和安全追加列在重启后保留数据`(@TempDir directory: Path) {
        val url = "jdbc:sqlite:${directory.resolve("upgrade.db")}"
        val timestamp = Timestamp.valueOf("2026-09-26 12:34:56")
        val table = AutoDdlTable("entry", listOf(
            AutoDdlColumn("id", AutoDdlLogicalType.INT64, nullable = false, primaryKey = true),
            AutoDdlColumn("created_at", AutoDdlLogicalType.DATETIME, nullable = false),
        ))
        DriverManager.getConnection(url).use { connection ->
            connection.createStatement().use { statement ->
                SqliteDdlRenderer.render(CreateTable(table)).forEach(statement::execute)
            }
            connection.prepareStatement("INSERT INTO entry VALUES (1, ?)").use { statement ->
                statement.setTimestamp(1, timestamp)
                statement.executeUpdate()
            }
        }
        DriverManager.getConnection(url).use { connection ->
            connection.createStatement().use { statement ->
                val column = AutoDdlColumn("status", AutoDdlLogicalType.INT32, nullable = false, defaultValue = "1")
                SqliteDdlRenderer.render(AddColumn("entry", column)).forEach(statement::execute)
                statement.executeQuery("SELECT created_at, status FROM entry WHERE id = 1").use { rows ->
                    assertTrue(rows.next())
                    assertEquals(timestamp, rows.getTimestamp(1))
                    assertEquals(1, rows.getInt(2))
                }
            }
        }
    }

    @Test
    fun `自增主键语法正确且不重复使用已删除的最大 ID`(@TempDir directory: Path) {
        val table = AutoDdlTable("entry", listOf(
            AutoDdlColumn("id", AutoDdlLogicalType.INT64, nullable = false, primaryKey = true, autoIncrement = true),
        ))
        DriverManager.getConnection("jdbc:sqlite:${directory.resolve("identity.db")}").use { connection ->
            connection.createStatement().use { statement ->
                SqliteDdlRenderer.render(CreateTable(table)).forEach(statement::execute)
                statement.execute("INSERT INTO entry DEFAULT VALUES")
                statement.execute("DELETE FROM entry")
                statement.execute("INSERT INTO entry DEFAULT VALUES")
                statement.executeQuery("SELECT id FROM entry").use { rows ->
                    assertTrue(rows.next())
                    assertEquals(2, rows.getInt(1))
                }
            }
        }
    }

    @Test
    fun `无法安全渲染的变更拒绝生成而不是静默丢弃`() {
        val column = AutoDdlColumn("value", AutoDdlLogicalType.TEXT, nullable = false)
        assertThrows(IllegalStateException::class.java) { SqliteDdlRenderer.render(AlterColumn("entry", column)) }
        assertThrows(IllegalArgumentException::class.java) { SqliteDdlRenderer.render(AddColumn("entry", column)) }
        assertThrows(IllegalArgumentException::class.java) {
            SqliteDdlRenderer.render(AddColumn("entry", column.copy(defaultValue = "CURRENT_TIMESTAMP")))
        }
        assertThrows(IllegalArgumentException::class.java) {
            SqliteDdlRenderer.render(CreateTable(AutoDdlTable("invalid\"table", listOf(column))))
        }
        assertThrows(IllegalStateException::class.java) {
            SqliteDdlRenderer.render(CreateTable(AutoDdlTable("entry", listOf(column.copy(logicalType = AutoDdlLogicalType.UNKNOWN)))))
        }
    }
}
