package site.addzero.frontend.compiler

import java.nio.charset.StandardCharsets
import java.nio.file.FileAlreadyExistsException
import java.nio.file.Files
import java.nio.file.Path

data class FrontendMaterializationResult(
    val createdFiles: List<String>,
    val skippedDirectories: List<String>,
)

class FrontendSourceWorkspace(sourceDirectory: Path) {
    private val sourceDirectory = sourceDirectory.toAbsolutePath().normalize()

    fun materialize(compilations: List<FrontendCompilation>): FrontendMaterializationResult {
        Files.createDirectories(sourceDirectory)
        val createdFiles = mutableListOf<String>()
        val skippedDirectories = mutableListOf<String>()
        compilations.sortedBy(FrontendCompilation::directoryName).forEach { compilation ->
            val target = sourceDirectory.resolve(compilation.directoryName).normalize()
            require(target.parent == sourceDirectory) {
                "生成目录超出前端源码根目录: ${compilation.directoryName}"
            }
            if (Files.exists(target)) {
                skippedDirectories += compilation.directoryName
                return@forEach
            }
            val temporary = Files.createTempDirectory(sourceDirectory, ".${compilation.directoryName}-")
            try {
                compilation.files.sortedBy(FrontendGeneratedFile::fileName).forEach { file ->
                    Files.writeString(temporary.resolve(file.fileName), file.content, StandardCharsets.UTF_8)
                }
                Files.move(temporary, target)
                createdFiles += compilation.files.map { file -> "${compilation.directoryName}/${file.fileName}" }.sorted()
            } catch (_: FileAlreadyExistsException) {
                skippedDirectories += compilation.directoryName
            } finally {
                temporary.toFile().deleteRecursively()
            }
        }
        return FrontendMaterializationResult(createdFiles.sorted(), skippedDirectories.sorted())
    }
}
