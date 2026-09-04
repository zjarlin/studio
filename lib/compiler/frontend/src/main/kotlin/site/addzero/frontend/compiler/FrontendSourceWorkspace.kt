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
    private val generatedDirectory = sourceDirectory.toAbsolutePath().normalize().resolve("generated")

    fun materialize(compilations: List<FrontendCompilation>): FrontendMaterializationResult {
        Files.createDirectories(generatedDirectory)
        val createdFiles = mutableListOf<String>()
        val skippedDirectories = mutableListOf<String>()
        compilations.sortedBy(FrontendCompilation::directoryName).forEach { compilation ->
            val target = generatedDirectory.resolve(compilation.directoryName).normalize()
            require(target.parent == generatedDirectory) {
                "生成目录超出前端生成目录: ${compilation.directoryName}"
            }
            if (Files.exists(target)) {
                skippedDirectories += "generated/${compilation.directoryName}"
                return@forEach
            }
            val temporary = Files.createTempDirectory(generatedDirectory, ".${compilation.directoryName}-")
            try {
                compilation.files.sortedBy(FrontendGeneratedFile::fileName).forEach { file ->
                    Files.writeString(temporary.resolve(file.fileName), file.content, StandardCharsets.UTF_8)
                }
                Files.move(temporary, target)
                createdFiles += compilation.files
                    .map { file -> "generated/${compilation.directoryName}/${file.fileName}" }
                    .sorted()
            } catch (_: FileAlreadyExistsException) {
                skippedDirectories += "generated/${compilation.directoryName}"
            } finally {
                temporary.toFile().deleteRecursively()
            }
        }
        return FrontendMaterializationResult(createdFiles.sorted(), skippedDirectories.sorted())
    }
}
