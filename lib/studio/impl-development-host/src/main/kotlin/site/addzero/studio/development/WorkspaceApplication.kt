package site.addzero.studio.development

import java.nio.file.Files
import java.nio.file.Path
import kotlin.io.path.readLines

internal fun workspaceApplicationId(workspace: Path): String? {
    // flat 布局（新工作区默认）：唯一应用模块在仓库根 backend/，标记文件直接放在那里。
    // legacy 布局：apps/<app>/.application-shell。两者互斥，不需要也不允许同时存在。
    val flatMarker = workspace.resolve("backend").resolve(APPLICATION_MARKER)
    if (Files.isRegularFile(flatMarker)) return readApplicationId(flatMarker)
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
