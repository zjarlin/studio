package site.addzero.toolchain.lowcode

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.lowcode.generator.LowcodeMetadata
import site.addzero.studio.runtime.METADATA_CONTRIBUTOR_RESOURCE
import site.addzero.studio.runtime.MetadataContributors
import java.nio.file.Files
import java.nio.file.Path

class ContributorModuleRelocationTest {
    @Test
    fun `契约模块搬迁后两种数据库继续使用原迁移身份`(@TempDir root: Path) {
        val module = root.resolve("lib/biz/example/contracts")
        val resources = module.resolve("src/main/resources")
        val manifest = resources.resolve(METADATA_CONTRIBUTOR_RESOURCE)
        Files.createDirectories(manifest.parent)
        Files.writeString(manifest, """
            {"formatVersion":1,"id":"example","migrationLocation":"classpath:db/studio/metadata/example","requires":[]}
        """.trimIndent())
        val index = root.resolve(".code-studio/contributors.json")
        Files.createDirectories(index.parent)
        Files.writeString(index, """
            {"formatVersion":1,"contributors":{"example":"lib/biz/example/contracts"}}
        """.trimIndent())
        val profile = root.resolve("profile.json")
        Files.writeString(profile, """{"id":"example","symbols":{},"capabilities":[]}""")
        val migrations = module.resolve("src/main/lowcode-metadata/db/studio/migration")
        Files.createDirectories(migrations)
        val output = root.resolve("output")
        packageContributorResources(
            contributorMetadataMigrationDirectory = migrations,
            contributorIndex = index,
            generationTargetProfile = profile,
            sourceTemplateDirectory = writeSourceTemplates(root.resolve("templates")),
            moduleResourcesDirectory = resources,
            generatedResourcesDirectory = output,
            contributorManifest = manifest,
            contributor = MetadataContributors.read(manifest.toUri().toURL()),
            metadata = LowcodeMetadata(emptyList(), emptyList(), emptyList(), emptyList()),
            runtimeContractModule = ":lib:biz:example",
        )
        listOf("migration", "migration-sqlite").forEach { dialect ->
            assertTrue(Files.exists(output.resolve("db/$dialect/R__lowcode_runtime_contract_lib_biz_example.sql")))
            assertFalse(Files.exists(output.resolve("db/$dialect/R__lowcode_runtime_contract_lib_biz_example_contracts.sql")))
        }
    }
}
