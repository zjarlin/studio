package site.addzero.biz.iot

import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.exists
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class IotModuleBoundaryTest {
    private val root = Path.of("..").toAbsolutePath().normalize()

    @Test
    fun `聚合目录不承载源码且生产依赖无环`() {
        assertFalse(root.resolve("src").exists())
        val modules = Files.list(root).use { paths ->
            paths.filter { it.resolve("module.yaml").exists() }.toList()
        } + listOf(root)
        val graph = modules.associateWith { module ->
            dependencies(module.resolve("module.yaml")).map { dependency -> module.resolve(dependency).normalize() }
        }
        fun visit(module: Path, ancestors: Set<Path>) {
            assertFalse(module in ancestors, "模块依赖成环: ${ancestors + module}")
            graph[module].orEmpty().forEach { dependency ->
                assertTrue(dependency.resolve("module.yaml").exists(), "依赖不存在: $dependency")
                assertFalse(dependency.fileName.toString() in setOf("iot-tests", "iot-test-support"))
                if (dependency in graph) {
                    visit(dependency, ancestors + module)
                }
            }
        }
        visit(root, emptySet())
    }

    @Test
    fun `契约保留迁移身份且生产依赖无环`() {
        val manifest = root.resolve("iot-contracts/module.yaml").readText()
        assertTrue(manifest.contains("runtimeContractModule: \":lib:biz:iot\""))
        assertTrue(root.resolve("iot-contracts/src/main/resources/db/migration/R__lowcode_runtime_contract_lib_biz_iot.sql").exists())
    }

    private fun dependencies(manifest: Path): List<String> {
        val lines = manifest.readText().lineSequence().dropWhile { it != "dependencies:" }.drop(1)
        return lines.takeWhile { it.isBlank() || it.startsWith(" ") }
            .mapNotNull { Regex("\\s+- (\\.\\.?/[^ :]+)").find(it)?.groupValues?.get(1) }
            .toList()
    }
}
