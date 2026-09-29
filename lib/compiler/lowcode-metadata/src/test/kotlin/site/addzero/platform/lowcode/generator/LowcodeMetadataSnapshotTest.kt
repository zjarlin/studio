package site.addzero.platform.lowcode.generator

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.Test

class LowcodeMetadataSnapshotTest {
    @Test
    fun `snapshot is deterministic and round trips`() {
        val metadata = LowcodeMetadata(
            models = emptyList(),
            dtoDefinitions = emptyList(),
            routeBindings = emptyList(),
            contracts = emptyList(),
        )

        val snapshot = LowcodeMetadataSnapshot(
            contributorId = "example.library",
            contributorIds = listOf("example.foundation", "example.library"),
            metadata = metadata,
        )
        val encoded = LowcodeMetadataSnapshots.encode(snapshot)

        assertEquals(encoded, LowcodeMetadataSnapshots.encode(LowcodeMetadataSnapshots.decode(encoded)))
        assertEquals(snapshot, LowcodeMetadataSnapshots.decode(encoded))
        assertEquals('\n', encoded.last())
    }

    @Test
    fun `snapshot omits empty frontend form required fields`() {
        val route = LsiLowcodeRoute(
            packageName = "example.record",
            qualifiedName = "example.record.Record",
            className = "Record",
            description = null,
            path = "/records",
            enabledOperations = setOf("PAGE"),
            properties = emptyList(),
        )
        val snapshot = LowcodeMetadataSnapshot(
            contributorId = "example.library",
            contributorIds = listOf("example.library"),
            metadata = LowcodeMetadata(
                models = emptyList(),
                dtoDefinitions = emptyList(),
                routeBindings = listOf(LowcodeRouteBinding("record", "example.library", route)),
                contracts = emptyList(),
            ),
        )

        assertFalse(LowcodeMetadataSnapshots.encode(snapshot).contains("formRequiredFields"))
    }

    @Test
    fun `snapshot canonicalizes contributor and feature order`() {
        val metadata = LowcodeMetadata(
            models = emptyList(),
            dtoDefinitions = emptyList(),
            routeBindings = emptyList(),
            contracts = emptyList(),
            conventionFiles = listOf(
                conventionFile("z", "ZService", "example.z", "example.library"),
                conventionFile("a", "AService", "example.a", "example.foundation"),
            ),
            features = listOf(
                feature("z", "example.z", "example.library"),
                feature("a", "example.a", "example.foundation"),
            ),
        )
        val snapshot = LowcodeMetadataSnapshot(
            contributorId = "example.library",
            contributorIds = listOf("example.library", "example.foundation"),
            metadata = metadata,
        )

        val encoded = LowcodeMetadataSnapshots.encode(snapshot)

        val contributorIds = encoded.substringAfter("\"contributorIds\"").substringBefore("\"metadata\"")
        assertTrue(contributorIds.indexOf("example.foundation") < contributorIds.indexOf("example.library"))
        assertTrue(encoded.indexOf("\"featureCode\" : \"a\"") < encoded.indexOf("\"featureCode\" : \"z\""))
        assertTrue(encoded.indexOf("\"fileCode\" : \"a\"") < encoded.indexOf("\"fileCode\" : \"z\""))
    }

    @Test
    fun `snapshot keeps only the requested contributor closure`() {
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
            setOf("example.application", "example.foundation"),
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
