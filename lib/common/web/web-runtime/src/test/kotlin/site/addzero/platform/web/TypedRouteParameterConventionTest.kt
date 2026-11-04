package site.addzero.platform.web

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.exists
import kotlin.io.path.isRegularFile

class TypedRouteParameterConventionTest {
    @Test
    fun `静态路由参数统一使用类型化委托`() {
        val repositoryRoot = repositoryRoot()
        val forbiddenPatterns = listOf(
            Regex("""(?:request\.)?(?:queryParameters|pathParameters)\["[^"]+"\]"""),
            Regex("""\b(?:required|optional|positive)[A-Za-z0-9_]*Query\("""),
            Regex("""(?:queryParameters|pathParameters)\.(?:required|optional)\("""),
        )
        val violations = mutableListOf<String>()

        Files.walk(repositoryRoot).use { paths ->
            paths.filter { path ->
                path.isRegularFile() &&
                    path.toString().endsWith(".kt") &&
                    path.toString().contains("/src/main/kotlin/")
            }.forEach { path ->
                Files.readAllLines(path).forEachIndexed { index, line ->
                    if (forbiddenPatterns.any { pattern -> pattern.containsMatchIn(line) }) {
                        violations += "${repositoryRoot.relativize(path)}:${index + 1}: ${line.trim()}"
                    }
                }
            }
        }

        assertEquals(emptyList<String>(), violations)
    }

    private fun repositoryRoot(): Path = generateSequence(Path.of("").toAbsolutePath()) { path -> path.parent }
        .first { path -> path.resolve("studio/lib/common/web/web-runtime/module.yaml").exists() }
}
