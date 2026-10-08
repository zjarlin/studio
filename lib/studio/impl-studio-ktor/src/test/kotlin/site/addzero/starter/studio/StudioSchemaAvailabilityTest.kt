package site.addzero.starter.studio

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path

/**
 * 桌面 SQLite 宿主没有 Studio schema。此前 hasContractTable/hasFunctionTable 直接执行
 * PostgreSQL 的 to_regclass，导致任意 Studio 动态操作请求抛 SQL 异常；这里固化方言行为。
 */
class StudioSchemaAvailabilityTest {
    @Test
    fun `SQLite 缺少元数据表时返回不可用而不是报错`(@TempDir directory: Path) {
        sqliteDataSource(directory).use { dataSource ->
            assertFalse(dataSource.studioTableExists("code_studio.lowcode_api_contract"))
            assertFalse(dataSource.studioTableExists("code_studio.lowcode_function"))
        }
    }

    @Test
    fun `SQLite 已建表时返回可用`(@TempDir directory: Path) {
        sqliteDataSource(directory).use { dataSource ->
            dataSource.connection.use { connection ->
                connection.createStatement().use { it.execute("CREATE TABLE lowcode_api_contract(id INTEGER)") }
            }
            assertTrue(dataSource.studioTableExists("lowcode_api_contract"))
            // 表名按原样匹配，不做 schema 前缀剥离，避免把同名表误判为 Studio 表。
            assertFalse(dataSource.studioTableExists("code_studio.lowcode_api_contract"))
        }
    }

    private fun sqliteDataSource(directory: Path) = DatabaseRuntime.createDataSource(
        DatabaseConfig(
            jdbcUrl = "jdbc:sqlite:${directory.resolve("application.db")}",
            username = "", password = "", driverClassName = "org.sqlite.JDBC",
            maximumPoolSize = 1, minimumIdle = 0,
        ),
    )
}
