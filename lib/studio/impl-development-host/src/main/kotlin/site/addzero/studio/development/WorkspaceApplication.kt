package site.addzero.studio.development

import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.readLines

internal fun workspaceApplicationId(workspace: Path): String? {
    val applications = workspace.resolve("apps")
    if (!Files.isDirectory(applications)) return null
    return Files.list(applications).use { paths ->
        paths
            .filter(Files::isDirectory)
            .map { directory -> directory.resolve(APPLICATION_MARKER) }
            .filter(Files::isRegularFile)
            .map(::readApplicationId)
            .toList()
            .filterNotNull()
            .singleOrNull()
    }
}

private fun readApplicationId(marker: Path): String? = marker.readLines()
    .firstOrNull { line -> line.startsWith(APPLICATION_ID_PREFIX) }
    ?.removePrefix(APPLICATION_ID_PREFIX)
    ?.trim()
    ?.takeIf(APPLICATION_ID::matches)

private const val APPLICATION_MARKER = ".application-shell"
private const val APPLICATION_ID_PREFIX = "application-id:"
private val APPLICATION_ID = Regex("[a-z][a-z0-9-]*")
