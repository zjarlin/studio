package site.addzero.platform.web

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.exists
import kotlin.io.path.isRegularFile

class RespondCallConventionTest {
    @Test
    fun `Ktor 响应调用保持独立且不内联其他逻辑`() {
        val repositoryRoot = repositoryRoot()
        val violations = mutableListOf<String>()

        Files.walk(repositoryRoot).use { paths ->
            paths.filter { path ->
                path.isRegularFile() &&
                    path.toString().endsWith(".kt") &&
                    path.toString().contains("/src/main/kotlin/") &&
                    !path.toString().contains("/lib/common/compiler/")
            }.forEach { path ->
                Files.readAllLines(path).forEachIndexed { index, line ->
                    val match = RESPONSE_CALL.find(line) ?: return@forEachIndexed
                    if (line.substring(0, match.range.first).isNotBlank()) {
                        violations += violation(repositoryRoot, path, index, line)
                        return@forEachIndexed
                    }
                    if (match.value.startsWith("call.respondBytesWriter") || match.value.startsWith("call.respondTextWriter")) {
                        return@forEachIndexed
                    }
                    val arguments = line.substring(match.range.last + 1)
                    if (!arguments.trimEnd().endsWith(')') || NESTED_LOGIC.containsMatchIn(arguments)) {
                        violations += violation(repositoryRoot, path, index, line)
                    }
                }
            }
        }

        assertEquals(emptyList<String>(), violations)
    }

    private fun violation(
        repositoryRoot: Path,
        path: Path,
        index: Int,
        line: String,
    ): String = "${repositoryRoot.relativize(path)}:${index + 1}: ${line.trim()}"

    private fun repositoryRoot(): Path = generateSequence(Path.of("").toAbsolutePath()) { path -> path.parent }
        .first { path -> path.resolve("studio/lib/common/web/web-runtime/module.yaml").exists() }

    private companion object {
        val RESPONSE_CALL = Regex("""call\.respond(?:[A-Z][A-Za-z0-9_]*)?(?:<[^>]+>)?\s*\(""")
        val NESTED_LOGIC = Regex("""\(|\{|\?:""")
    }
}
