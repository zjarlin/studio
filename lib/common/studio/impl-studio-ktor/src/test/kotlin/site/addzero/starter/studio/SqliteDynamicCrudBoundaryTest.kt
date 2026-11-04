package site.addzero.starter.studio

import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.lowcode.generator.LowcodeHttpMethod
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path

class SqliteDynamicCrudBoundaryTest {
    @Test
    fun `无 Studio schema 的 SQLite 应用只使用编译契约`(@TempDir directory: Path) {
        val config = DatabaseConfig(
            jdbcUrl = "jdbc:sqlite:${directory.resolve("application.db")}", username = "", password = "",
            driverClassName = "org.sqlite.JDBC", maximumPoolSize = 1, minimumIdle = 0,
        )
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            val resolver = DatabaseDynamicCrudResolver(dataSource, FixedCallContextProvider())
            assertTrue(resolver.controllers().isEmpty())
            assertNull(resolver.resolve(LowcodeHttpMethod.GET, "/example/page"))
            dataSource.connection.use { connection ->
                connection.createStatement().use { it.execute("CREATE TABLE lowcode_model(id INTEGER)") }
            }
            assertTrue(resolver.controllers().isEmpty())
        }
    }
}
