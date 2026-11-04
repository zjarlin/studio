package site.addzero.toolchain.lowcode

import org.flywaydb.core.Flyway
import org.jetbrains.amper.plugins.Classpath
import org.jetbrains.amper.plugins.Dependency
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.lowcode.generator.GenerationTargetSymbols
import site.addzero.platform.lowcode.generator.LowcodeMetadataDatabaseConfig
import site.addzero.platform.lowcode.generator.LowcodeMetadataDatabaseReader
import site.addzero.studio.runtime.GenerationTargetProfile
import site.addzero.studio.runtime.GenerationTargetProfiles
import site.addzero.studio.runtime.METADATA_CONTRIBUTOR_RESOURCE
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager
import java.util.UUID

class JdbcMetadataBuildTest {
    @Test
    fun `直接读取独立 schema 的修改且构建不读写元数据快照`(@TempDir workspace: Path) {
        val jdbcUrl = System.getenv("METADATA_TEST_JDBC_URL")
        assumeTrue(!jdbcUrl.isNullOrBlank(), "未配置独立 PostgreSQL 集成测试连接")
        val username = requireNotNull(System.getenv("METADATA_TEST_USERNAME"))
        val password = requireNotNull(System.getenv("METADATA_TEST_PASSWORD"))
        val schema = "metadata_build_test_" + UUID.randomUUID().toString().replace("-", "")
        val config = LowcodeMetadataDatabaseConfig(jdbcUrl!!, username, password, schema)
        val repository = generateSequence(Path.of("").toAbsolutePath()) { it.parent }
            .first { Files.exists(it.resolve("studio/lib/common/studio/server/src/main/resources/db/studio/core")) }
        val core = repository.resolve("studio/lib/common/studio/server/src/main/resources/db/studio/core")
        try {
            Flyway.configure().dataSource(jdbcUrl, username, password)
                .schemas(schema).defaultSchema(schema).placeholders(mapOf("studioSchema" to schema))
                .locations("filesystem:$core").cleanDisabled(true).load().migrate()
            DriverManager.getConnection(jdbcUrl, username, password).use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute("""
                        INSERT INTO $schema.metadata_contributor VALUES ('example', 1, 'classpath:db/studio/metadata/example');
                        INSERT INTO $schema.lowcode_definition (id, code, display_name) VALUES (1, 'example', 'Example');
                        INSERT INTO $schema.library_definition VALUES (1, '{"packagePrefix":"example"}');
                        INSERT INTO $schema.library_feature (id, library_id, feature_code, name) VALUES (1, 1, 'catalog', 'Catalog');
                        INSERT INTO $schema.lowcode_model
                            (id, feature_id, model_code, name, class_name, table_name, model_type, entity_config, route_config)
                        VALUES (1, 1, 'entry', 'Entry', 'Entry', 'entry', 'ENTITY',
                            '{"baseMode":"INHERITED","inheritedProperties":[{"name":"id","kotlinType":"Long","dbColumn":"id","required":true,"id":true}]}',
                            '{"className":"Entry","description":"Entry","path":"/entry","enabledOperations":["PAGE"],"properties":[]}');
                        INSERT INTO $schema.lowcode_dictionary
                            (id, dictionary_code, name, generate_enum, owner_model_id, enum_class_name)
                        VALUES (1, 'entry_state', 'State', true, 1, 'EntryState');
                        INSERT INTO $schema.lowcode_dictionary_item (dictionary_id, order_no, value, label, enum_name)
                        VALUES (1, 0, 'READY', 'Ready', 'READY');
                    """.trimIndent())
                }
            }
            val metadata = LowcodeMetadataDatabaseReader.read(config, setOf("example"))
            assertEquals(listOf("entry"), metadata.models.map { it.modelCode })
            assertEquals("Ready", metadata.dictionaries.single().items.single().label)
            assertThrows(IllegalArgumentException::class.java) {
                LowcodeMetadataDatabaseReader.read(config, setOf("missing"))
            }
            val module = workspace.resolve("lib/example")
            val resources = module.resolve("src/main/resources")
            val manifest = resources.resolve(METADATA_CONTRIBUTOR_RESOURCE)
            Files.createDirectories(manifest.parent)
            Files.writeString(manifest, """{"formatVersion":1,"id":"example","migrationLocation":"classpath:db/studio/metadata/example","requires":[]}""")
            val migrations = module.resolve("src/main/lowcode-metadata/db/studio/migration")
            Files.createDirectories(migrations)
            val obsolete = module.resolve("src/main/lowcode-metadata/metadata.json")
            Files.writeString(obsolete, "invalid historical fixture; must never be read")
            val index = workspace.resolve(".code-studio/contributors.json")
            Files.createDirectories(index.parent)
            Files.writeString(index, """{"formatVersion":1,"contributors":{"example":"lib/example"}}""")
            val profile = workspace.resolve("target-profile.json")
            Files.writeString(profile, GenerationTargetProfiles.encode(GenerationTargetProfile(
                id = "test", symbols = GenerationTargetSymbols.keys.associateWith { "example.runtime" },
            )))
            val localConfig = workspace.resolve("local.yaml")
            Files.writeString(localConfig, """
                metadataDatabase:
                  url: ${'$'}{METADATA_TEST_JDBC_URL}
                  username: ${'$'}{METADATA_TEST_USERNAME}
                  password: ${'$'}{METADATA_TEST_PASSWORD}
                  schema: $schema
            """.trimIndent())
            val templates = writeSourceTemplates(workspace.resolve("templates"))
            val compiled = workspace.resolve("compiled")
            val scaffolds = workspace.resolve("scaffolds")
            val classpath = object : Classpath {
                override val dependencies: List<Dependency> = emptyList()
                override val resolvedFiles: List<Path> = emptyList()
            }
            fun compile() = compileLowcodeSources(
                contributorManifest = manifest, generationTargetProfile = profile, sourceTemplateDirectory = templates,
                sourceContributorIds = emptyList(), contributorIndex = index, contributorClasspath = classpath,
                compiledSourceDirectory = compiled, scaffoldSourceDirectory = scaffolds,
                developmentDatabaseConfig = localConfig,
            )
            compile()
            val before = generatedText(compiled)
            assertTrue(before.contains("READY"))
            DriverManager.getConnection(jdbcUrl, username, password).use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute("""
                        UPDATE $schema.lowcode_dictionary_item SET value = 'RUNNING', enum_name = 'RUNNING', label = 'Running';
                    """.trimIndent())
                }
            }
            compile()
            val after = generatedText(compiled)
            assertTrue(after.contains("RUNNING"))
            assertFalse(after.contains("READY"))
            assertEquals("invalid historical fixture; must never be read", Files.readString(obsolete))
            packageContributorMetadata(migrations, index, profile, templates, resources, workspace.resolve("resources"), localConfig)
            assertFalse(Files.exists(workspace.resolve("resources/META-INF/code-studio/snapshots")))
            assertTrue(Files.exists(workspace.resolve("resources/db/migration-sqlite/R__lowcode_runtime_contract_lib_example.sql")))
        } finally {
            DriverManager.getConnection(jdbcUrl, username, password).use { connection ->
                connection.createStatement().use { statement -> statement.execute("DROP SCHEMA IF EXISTS $schema CASCADE") }
            }
        }
    }

    private fun generatedText(directory: Path): String = Files.walk(directory).use { files ->
        files.filter(Files::isRegularFile).sorted().map(Files::readString).toList().joinToString("\n")
    }
}
