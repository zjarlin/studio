package site.addzero.platform.lowcode.generator

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.Test

class LowcodeMetadataContributorsTest {
    @Test
    fun `只保留 contributor 及其函数依赖闭包`() {
        val metadata = LowcodeMetadata(
            models = emptyList(),
            dtoDefinitions = emptyList(),
            routeBindings = emptyList(),
            contracts = emptyList(),
            conventionFiles = listOf(
                conventionFile("application", "ApplicationService", "example.application", "example.application"),
                conventionFile("unrelated", "UnrelatedService", "example.unrelated", "example.unrelated"),
            ),
            features = listOf(
                feature("application", "example.application", "example.application"),
                feature("foundation", "example.foundation", "example.foundation"),
                feature("unrelated", "example.unrelated", "example.unrelated"),
            ),
            functions = listOf(
                function("application.entry", listOf("foundation.normalize"), feature("application", "example.application", "example.application")),
                function("foundation.normalize", emptyList(), feature("foundation", "example.foundation", "example.foundation")),
                function("unrelated.dead", emptyList(), feature("unrelated", "example.unrelated", "example.unrelated")),
            ),
        )

        val restricted = metadata.restrictToContributors(
            setOf("example.application"),
        )

        assertEquals(
            setOf("example.application", "example.foundation"),
            restricted.features.map(LsiLowcodeFeature::contributorId).toSet(),
        )
        assertEquals(listOf("application"), restricted.conventionFiles.map(LsiConventionFile::fileCode))
        assertEquals(
            setOf("application.entry", "foundation.normalize"),
            restricted.functions.map(LowcodeStoredFunctionMeta::functionCode).toSet(),
        )
    }

    @Test
    fun `函数依赖循环在元数据构造阶段被拒绝`() {
        val feature = feature("billing", "example.billing", "example.billing")
        val error = assertThrows<IllegalArgumentException> {
            LowcodeMetadata(
                models = emptyList(),
                dtoDefinitions = emptyList(),
                routeBindings = emptyList(),
                contracts = emptyList(),
                features = listOf(feature),
                functions = listOf(
                    function("billing.total", listOf("billing.tax"), feature),
                    function("billing.tax", listOf("billing.total"), feature),
                ),
            )
        }

        assertTrue(error.message.orEmpty().contains("函数依赖存在循环"))
    }

    private fun feature(code: String, packageName: String, contributorId: String) = LsiLowcodeFeature(
        featureCode = code,
        name = code,
        packageName = packageName,
        contributorId = contributorId,
    )

    private fun conventionFile(
        code: String,
        className: String,
        packageName: String,
        contributorId: String,
    ) = LsiConventionFile(
        fileCode = code,
        name = code,
        className = className,
        kind = LsiConventionFileKind.SERVICE,
        packageName = packageName,
        contributorId = contributorId,
    )

    private fun function(
        code: String,
        dependencies: List<String>,
        feature: LsiLowcodeFeature,
    ) = LowcodeStoredFunctionMeta(
        functionCode = code,
        name = code,
        featurePackageName = feature.packageName,
        contributorId = feature.contributorId,
        parameterNames = emptyList(),
        dependencies = dependencies,
        body = "return null",
    )
}
