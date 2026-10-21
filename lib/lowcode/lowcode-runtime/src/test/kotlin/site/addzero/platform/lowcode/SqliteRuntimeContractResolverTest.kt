package site.addzero.platform.lowcode

import org.babyfish.jimmer.sql.dialect.SQLiteDialect
import org.babyfish.jimmer.sql.kt.newKSqlClient
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.lowcode.generator.LowcodeRuntimeContractDialect
import site.addzero.platform.lowcode.generator.LowcodeRuntimeContractMigrationGenerator
import site.addzero.platform.lowcode.generator.LsiLowcodeContract
import site.addzero.platform.lowcode.generator.LsiLowcodeProperty
import site.addzero.platform.lowcode.generator.LsiLowcodeRoute
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Files
import java.nio.file.Path
import java.sql.SQLException

class SqliteRuntimeContractResolverTest {
    @Test
    fun `真实 SQLite 迁移支持 Jimmer JSON 契约及实体名查询`(@TempDir directory: Path) {
        val route = LsiLowcodeRoute(
            packageName = "site.addzero.platform.lowcode",
            qualifiedName = requireNotNull(ExampleDefaultRecord::class.qualifiedName),
            className = "ExampleDefaultRecord", modelCode = "record's", description = "用户's 记录",
            path = "/records", enabledOperations = setOf("PAGE"), properties = listOf(
                LsiLowcodeProperty("title", "string", null, false, null, null, label = "标题", listVisible = true),
            ),
        )
        val contract = LsiLowcodeContract(
            contractCode = "report", name = "Report", packageName = "example", className = "Report",
            path = "/report", contributorId = "example",
        )
        val migration = LowcodeRuntimeContractMigrationGenerator.generate(
            ":example", listOf(route), listOf(contract), LowcodeRuntimeContractDialect.SQLITE,
        )
        val migrations = Files.createDirectory(directory.resolve("migrations"))
        Files.writeString(migrations.resolve("${migration.fileName}.sql"), migration.content)
        val config = DatabaseConfig(
            jdbcUrl = "jdbc:sqlite:${directory.resolve("runtime.db")}", username = "", password = "",
            driverClassName = "org.sqlite.JDBC", maximumPoolSize = 1, minimumIdle = 0,
            migrationLocations = listOf("classpath:db/migration-sqlite", "filesystem:$migrations"),
        )
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            DatabaseRuntime.migrate(dataSource, config)
            DatabaseRuntime.migrate(dataSource, config)
            val sqlClient = newKSqlClient {
                setConnectionManager(DatabaseRuntime.createConnectionManager(dataSource))
                setDialect(SQLiteDialect())
            }
            val resolver = SqlLowcodeContractResolver(sqlClient)
            assertEquals("/records", resolver.requireModel("record's").path)
            assertEquals("标题", resolver.requireModel("record's").toPageMetadata().columns.single().label)
            assertEquals("用户's 记录", resolver.requireModel("record's", ExampleDefaultRecord::class).modelDescription)
            assertEquals("/report", resolver.requireContract("report").path)
            assertThrows(IllegalStateException::class.java) { resolver.requireModel("missing") }
            dataSource.connection.use { connection ->
                connection.createStatement().use { statement ->
                    assertThrows(SQLException::class.java) {
                        statement.execute("INSERT INTO lowcode_runtime_contract VALUES ('invalid', ':example', 'not-json', NULL)")
                    }
                    assertThrows(SQLException::class.java) {
                        statement.execute("INSERT INTO lowcode_runtime_contract VALUES ('invalid', ':example', '{}', '{}')")
                    }
                }
            }
        }
    }
}
