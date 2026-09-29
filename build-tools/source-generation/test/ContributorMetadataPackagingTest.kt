package site.addzero.toolchain.lowcode

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.studio.runtime.GENERATION_TARGET_PROFILE_RESOURCE
import site.addzero.studio.runtime.METADATA_CONTRIBUTOR_RESOURCE
import site.addzero.studio.runtime.metadataSnapshotResource
import site.addzero.platform.lowcode.generator.LowcodeMetadata
import site.addzero.platform.lowcode.generator.LowcodeMetadataSnapshot
import site.addzero.platform.lowcode.generator.LowcodeMetadataSnapshots
import site.addzero.platform.lowcode.generator.LowcodeModelKind
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LowcodeRuntimeContractMigrationGenerator
import site.addzero.platform.lowcode.generator.LsiLowcodeRoute
import site.addzero.platform.lowcode.generator.LsiLowcodeTree
import site.addzero.platform.lowcode.generator.SourceTemplateCatalog
import site.addzero.platform.lowcode.generator.SourceTemplateKind
import java.nio.file.Files
import java.nio.file.Path

class ContributorMetadataPackagingTest {
    @Test
    fun `打包完整 contributor 运行时契约`(@TempDir workspace: Path) {
        val module = workspace.resolve("apps/example")
        val resources = module.resolve("src/main/resources")
        val manifest = resources.resolve(METADATA_CONTRIBUTOR_RESOURCE)
        val manifestContent =
            """
            {
              "formatVersion": 1,
              "id": "example-app",
              "migrationLocation": "classpath:db/studio/metadata/example-app",
              "requires": []
            }
            """.trimIndent() + "\n"
        Files.createDirectories(manifest.parent)
        Files.writeString(manifest, manifestContent)
        val migrations = module.resolve("src/main/lowcode-metadata/db/studio/migration")
        Files.createDirectories(migrations)
        Files.writeString(migrations.resolve("R__example_app.sql"), "SELECT '${'$'}{contributorId}';\n")
        val profile = workspace.resolve("target-profile.json")
        Files.writeString(
            profile,
            """
            {
              "id": "example",
              "symbols": {},
              "capabilities": []
            }
            """.trimIndent() + "\n",
        )
        Files.writeString(resources.resolve("logback.xml"), "<configuration/>\n")
        val staleRuntimeContract = resources.resolve("db/migration/R__lowcode_runtime_contract_apps_example.sql")
        Files.createDirectories(staleRuntimeContract.parent)
        Files.writeString(staleRuntimeContract, "-- stale\n")
        val renamedRuntimeContract = resources.resolve("db/migration/R__lowcode_runtime_contract_legacy_example.sql")
        Files.writeString(
            renamedRuntimeContract,
            LowcodeRuntimeContractMigrationGenerator.GENERATED_MARKER + "\n-- stale module path\n",
        )
        val snapshot = LowcodeMetadataSnapshot(
            contributorId = "example-app",
            contributorIds = listOf("example-app"),
            metadata = LowcodeMetadata(
                models = listOf(
                    LowcodeModelMeta(
                        id = 1,
                        modelCode = "category",
                        name = "分类",
                        packageName = "example.category",
                        className = "Category",
                        tableName = "category",
                        kind = LowcodeModelKind.ENTITY,
                        status = 1,
                        version = 1,
                        contributorId = "example-app",
                        routeConfig = LsiLowcodeRoute(
                            className = "Category",
                            description = "分类",
                            path = "/category",
                            enabledOperations = setOf("PAGE", "TREE"),
                            tree = LsiLowcodeTree("parentId", "children", "name", null),
                            properties = emptyList(),
                            modelCode = "category",
                        ),
                        fields = emptyList(),
                        queries = emptyList(),
                        relations = emptyList(),
                    ),
                ),
                dtoDefinitions = emptyList(),
                routeBindings = emptyList(),
                contracts = emptyList(),
            ),
        )
        val snapshotFile = workspace.resolve("metadata.json")
        val snapshotContent = LowcodeMetadataSnapshots.encode(snapshot)
        Files.writeString(snapshotFile, snapshotContent)
        val output = workspace.resolve("output")
        val templates = writeSourceTemplates(workspace.resolve("templates"))
        val contributorIndex = workspace.resolve(".code-studio/contributors.json")
        Files.createDirectories(contributorIndex.parent)
        Files.writeString(
            contributorIndex,
            """
            {
              "formatVersion": 1,
              "contributors": {
                "example-app": "apps/example"
              }
            }
            """.trimIndent() + "\n",
        )
        Files.createDirectories(output)
        Files.writeString(output.resolve("stale.txt"), "stale\n")

        packageContributorMetadata(
            contributorMetadataMigrationDirectory = migrations,
            contributorIndex = contributorIndex,
            generationTargetProfile = profile,
            sourceTemplateDirectory = templates,
            metadataSnapshot = snapshotFile,
            moduleResourcesDirectory = resources,
            generatedResourcesDirectory = output,
        )

        assertFalse(Files.exists(output.resolve("stale.txt")))
        assertEquals("<configuration/>\n", Files.readString(output.resolve("logback.xml")))
        val runtimeContract = Files.readString(output.resolve("db/migration/R__lowcode_runtime_contract_apps_example.sql"))
        assertTrue(runtimeContract.startsWith("-- generated by studio，请勿手工修改。"))
        assertTrue(runtimeContract.contains("'MODEL:category'"))
        assertTrue(runtimeContract.contains("':apps:example'"))
        assertTrue(runtimeContract.contains("\"TREE\""))
        assertFalse(runtimeContract.contains("-- stale"))
        assertFalse(Files.exists(output.resolve("db/migration/R__lowcode_runtime_contract_legacy_example.sql")))
        assertEquals(manifestContent, Files.readString(output.resolve(METADATA_CONTRIBUTOR_RESOURCE)))
        assertEquals(
            snapshotContent,
            Files.readString(output.resolve(metadataSnapshotResource("example-app"))),
        )
        assertEquals(
            "SELECT '${'$'}{contributorId}';\n",
            Files.readString(output.resolve("db/studio/metadata/example-app/R__example_app.sql")),
        )
        assertEquals(
            """
            {
              "id" : "example",
              "symbols" : { },
              "capabilities" : [ ]
            }
            """.trimIndent() + "\n",
            Files.readString(output.resolve(GENERATION_TARGET_PROFILE_RESOURCE)),
        )
        SourceTemplateKind.entries.forEach { kind ->
            assertEquals(
                SourceTemplateCatalog.DEFAULT.source(kind),
                Files.readString(output.resolve(kind.resourcePath("example-app"))),
            )
        }
    }
}
