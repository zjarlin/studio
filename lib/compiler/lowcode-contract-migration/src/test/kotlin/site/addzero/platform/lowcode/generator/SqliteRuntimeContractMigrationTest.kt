package site.addzero.platform.lowcode.generator

import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class SqliteRuntimeContractMigrationTest {
    @Test
    fun `SQLite 契约迁移可执行并在更新和清空时保持模块隔离`(@TempDir directory: Path) {
        val jdbcUrl = "jdbc:sqlite:${directory.resolve("contracts.db")}"
        DriverManager.getConnection(jdbcUrl).use { connection ->
            connection.createStatement().use { statement ->
                statement.execute("CREATE TABLE lowcode_runtime_contract(contract_key TEXT PRIMARY KEY, target_module TEXT NOT NULL, route_config TEXT, contract_config TEXT)")
                statement.execute("INSERT INTO lowcode_runtime_contract VALUES ('MODEL:other', ':other', '{}', NULL)")
            }
        }
        val route = LsiLowcodeRoute(
            packageName = "example.records", qualifiedName = "example.records.Record", className = "Record",
            modelCode = "record's", description = "用户's 记录\n含分号;与 \$lowcode\$",
            path = "/records", enabledOperations = setOf("PAGE"), properties = emptyList(),
        )
        val contract = LsiLowcodeContract(
            contractCode = "statistics", name = "统计's", packageName = "example.records",
            className = "Statistics", path = "/statistics", contributorId = "example",
        )
        val migration = generate(listOf(route), listOf(contract))
        assertTrue(migration.relativePath.startsWith("src/main/resources/db/migration-sqlite/"))
        assertEquals(LowcodeRuntimeContractMigrationGenerator.GENERATED_MARKER, migration.content.lineSequence().first())
        assertFalse(migration.content.contains("::JSONB"))
        assertFalse(migration.content.contains("to_regclass"))
        val parsed = LowcodeRuntimeContractMigrationParser.parse(migration.content)
        assertEquals(route.description, parsed.routes.getValue("record's").description)
        assertEquals(contract.name, parsed.contracts.getValue("statistics").name)

        val migrations = Files.createDirectory(directory.resolve("migrations"))
        val file = migrations.resolve("${migration.fileName}.sql")
        Files.writeString(file, migration.content)
        val flyway = Flyway.configure()
            .dataSource(jdbcUrl, "", "")
            .locations("filesystem:$migrations")
            .baselineOnMigrate(true)
            .load()
        flyway.migrate()
        assertEquals(3, rowCount(jdbcUrl))
        DriverManager.getConnection(jdbcUrl).use { connection ->
            connection.prepareStatement("SELECT json_extract(route_config, '$.description') FROM lowcode_runtime_contract WHERE contract_key = ?").use { statement ->
                statement.setString(1, "MODEL:record's")
                statement.executeQuery().use { rows ->
                    assertTrue(rows.next())
                    assertEquals(route.description, rows.getString(1))
                }
            }
        }

        Files.writeString(file, generate(listOf(route.copy(description = "updated")), emptyList()).content)
        flyway.migrate()
        assertEquals(2, rowCount(jdbcUrl))
        Files.writeString(file, generate(emptyList(), emptyList()).content)
        flyway.migrate()
        assertEquals(1, rowCount(jdbcUrl))
    }

    private fun generate(routes: List<LsiLowcodeRoute>, contracts: List<LsiLowcodeContract>): LowcodeGeneratedFile =
        LowcodeRuntimeContractMigrationGenerator.generate(
            targetModule = ":example:records'", routes = routes, contracts = contracts,
            dialect = LowcodeRuntimeContractDialect.SQLITE,
        )

    private fun rowCount(jdbcUrl: String): Int = DriverManager.getConnection(jdbcUrl).use { connection ->
        connection.createStatement().use { statement ->
            statement.executeQuery("SELECT count(*) FROM lowcode_runtime_contract").use { rows ->
                check(rows.next())
                rows.getInt(1)
            }
        }
    }
}
