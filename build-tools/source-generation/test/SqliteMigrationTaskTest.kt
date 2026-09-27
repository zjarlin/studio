package site.addzero.toolchain.lowcode

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.lowcode.generator.LowcodeEntityBaseMode
import site.addzero.platform.lowcode.generator.LowcodeMetadata
import site.addzero.platform.lowcode.generator.LowcodeMetadataSnapshot
import site.addzero.platform.lowcode.generator.LowcodeMetadataSnapshots
import site.addzero.platform.lowcode.generator.LowcodeModelKind
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeEntityConfig
import site.addzero.platform.lowcode.generator.LsiLowcodeInheritedProperty
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

class SqliteMigrationTaskTest {
    @Test
    fun `显式快照生成增量后再次执行收敛且不修改输入`(@TempDir directory: Path) {
        val manifest = directory.resolve("contributor.json")
        Files.writeString(manifest, """{"formatVersion":1,"id":"example","migrationLocation":"classpath:db/studio/metadata/example","requires":[]}""")
        val model = LowcodeModelMeta(
            id = 1, modelCode = "entry", name = "Entry", packageName = "example", className = "Entry",
            tableName = "entry", kind = LowcodeModelKind.ENTITY, status = 1, version = 1, contributorId = "example",
            fields = emptyList(), queries = emptyList(), relations = emptyList(),
            entityConfig = LsiLowcodeEntityConfig(
                baseMode = LowcodeEntityBaseMode.INHERITED,
                inheritedProperties = listOf(
                    LsiLowcodeInheritedProperty("id", "Long", "id", required = true, id = true),
                    LsiLowcodeInheritedProperty("note", "String", "note", required = false),
                ),
            ),
        )
        val snapshot = directory.resolve("metadata.json")
        Files.writeString(snapshot, LowcodeMetadataSnapshots.encode(LowcodeMetadataSnapshot(
            contributorId = "example", contributorIds = listOf("example"), metadata = LowcodeMetadata(
                models = listOf(model), dtoDefinitions = emptyList(), routeBindings = emptyList(), contracts = emptyList(),
            ),
        )))
        val database = directory.resolve("schema.db")
        val url = "jdbc:sqlite:$database"
        DriverManager.getConnection(url).use { connection ->
            connection.createStatement().use { it.execute("CREATE TABLE entry (id INTEGER NOT NULL PRIMARY KEY)") }
        }
        val original = Files.readAllBytes(database).toList()
        val output = directory.resolve("output")
        generateSqliteMigration(manifest, snapshot, database, output)
        val sql = Files.readString(output.resolve("candidate.sql"))
        assertTrue(sql.contains("ADD COLUMN"))
        assertFalse(sql.contains("CREATE TABLE"))
        assertEquals(original, Files.readAllBytes(database).toList())
        DriverManager.getConnection(url).use { connection ->
            connection.createStatement().use { it.execute(sql) }
        }
        generateSqliteMigration(manifest, snapshot, database, output)
        assertFalse(Files.readString(output.resolve("candidate.sql")).contains("ADD COLUMN"))
    }

    @Test
    fun `未配置丢失或活动快照在连接前被拒绝`(@TempDir directory: Path) {
        val nonexistent = directory.resolve("missing.db")
        val manifest = directory.resolve("unused.json")
        val output = directory.resolve("output")
        assertThrows(IllegalArgumentException::class.java) { generateSqliteMigration(manifest, manifest, null, output) }
        assertThrows(IllegalArgumentException::class.java) { generateSqliteMigration(manifest, manifest, nonexistent, output) }
        assertFalse(Files.exists(nonexistent))
        val database = directory.resolve("schema.db")
        Files.write(database, byteArrayOf())
        Files.write(directory.resolve("schema.db-wal"), byteArrayOf())
        assertThrows(IllegalArgumentException::class.java) { generateSqliteMigration(manifest, manifest, database, output) }
        assertFalse(Files.exists(output))
    }
}
