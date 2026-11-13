package site.addzero.platform.lowcode

import org.babyfish.jimmer.sql.dialect.SQLiteDialect
import org.babyfish.jimmer.sql.kt.newKSqlClient
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.lowcode.contract.LsiLowcodeContract
import site.addzero.platform.lowcode.contract.LsiLowcodeProperty
import site.addzero.platform.lowcode.contract.LsiLowcodeRoute
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.platform.web.platformObjectMapper
import java.nio.file.Files
import java.nio.file.Path
import java.sql.SQLException

/**
 * 快照是手工维护的 SQL 文件（生成器已退役），这里用真实的 [LsiLowcodeRoute] / [LsiLowcodeContract]
 * 序列化出 JSON、按 `db/migration-sqlite` 的既有格式拼字面量，验证
 * [SqlLowcodeContractResolver] 在真实 SQLite 上可用。
 */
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
        val migrations = Files.createDirectory(directory.resolve("migrations"))
        Files.writeString(
            migrations.resolve("R__lowcode_runtime_contract_example.sql"),
            runtimeContractSnapshot(":example", listOf(route), listOf(contract)),
        )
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

/**
 * 手工维护快照的格式：按 target_module 先删后写，JSON 用单引号字面量并把内部 `'` 转义为 `''`。
 * 不使用 PostgreSQL 的 DO 块、dollar quoting 或 `::JSONB`，也不使用 `to_regclass`。
 */
private fun runtimeContractSnapshot(
    targetModule: String,
    routes: List<LsiLowcodeRoute>,
    contracts: List<LsiLowcodeContract>,
): String {
    val objectMapper = platformObjectMapper()
    fun String.literal(): String = replace("'", "''")
    fun Any.toJsonLiteral(): String = "'${objectMapper.writeValueAsString(this).literal()}'"

    val rows = buildList {
        routes.sortedBy { route -> "MODEL:${route.modelCode}" }.forEach { route ->
            val modelCode = requireNotNull(route.modelCode?.takeIf(String::isNotBlank))
            add("    ('MODEL:${modelCode.literal()}', '${targetModule.literal()}', ${route.toJsonLiteral()}, NULL)")
        }
        contracts.sortedBy { contract -> "CONTRACT:${contract.contractCode}" }.forEach { contract ->
            add(
                "    ('CONTRACT:${contract.contractCode.literal()}', '${targetModule.literal()}', NULL, " +
                    "${contract.toJsonLiteral()})",
            )
        }
    }
    val upsert = if (rows.isEmpty()) "" else buildString {
        appendLine("INSERT INTO lowcode_runtime_contract (contract_key, target_module, route_config, contract_config)")
        appendLine("VALUES")
        appendLine(rows.joinToString(",\n"))
        appendLine("ON CONFLICT (contract_key) DO UPDATE")
        appendLine("SET target_module = EXCLUDED.target_module,")
        appendLine("    route_config = EXCLUDED.route_config,")
        appendLine("    contract_config = EXCLUDED.contract_config;")
    }
    return buildString {
        appendLine("-- 运行时低代码契约快照：手工维护，不是生成产物。")
        appendLine("-- 运行时低代码契约快照格式: 1")
        appendLine("-- SQL 方言: SQLITE")
        appendLine("DELETE FROM lowcode_runtime_contract WHERE target_module = '${targetModule.literal()}';")
        append(upsert)
    }
}
