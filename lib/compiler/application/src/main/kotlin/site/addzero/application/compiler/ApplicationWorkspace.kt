package site.addzero.application.compiler

import java.nio.charset.StandardCharsets
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path
import java.nio.file.StandardCopyOption
import java.util.Comparator
import java.util.UUID

/** 将应用源码和流水线发布到同一个受管应用目录。 */
class ApplicationWorkspace(
    applicationsDirectory: Path,
) {
    private val applicationsDirectory = applicationsDirectory.toAbsolutePath().normalize()

    fun targetConflict(applicationId: String): String? =
        unmanagedDirectoryConflict(
            directory = applicationDirectory(applicationId),
            applicationId = applicationId,
            label = "应用",
        )

    fun publish(compilation: ApplicationCompilation) {
        require(isValidApplicationId(compilation.applicationId)) {
            "应用标识不合法: ${compilation.applicationId}"
        }
        require(!isReservedApplicationGatewaySegment(compilation.applicationId)) {
            "应用标识与平台保留路径冲突: ${compilation.applicationId}"
        }
        targetConflict(compilation.applicationId)?.let { conflict -> error(conflict) }
        Files.createDirectories(applicationsDirectory)

        val publication = publication(
            targetDirectory = applicationDirectory(compilation.applicationId),
            files = compilation.distributionFiles(),
            applicationId = compilation.applicationId,
            role = "application",
        )
        try {
            preparePublication(publication)
            replaceManagedDirectory(publication)
            deleteDirectory(publication.backupDirectory)
        } finally {
            deleteDirectory(publication.stagingDirectory)
            deleteDirectory(publication.backupDirectory)
        }
        removeLegacyTeamcityDirectory(compilation.applicationId)
    }

    fun synchronize(compilations: List<ApplicationCompilation>) {
        val activeApplicationIds = compilations.map(ApplicationCompilation::applicationId).toSet()
        compilations.sortedBy(ApplicationCompilation::applicationId).forEach(::publish)
        removeInactiveManagedDirectories(applicationsDirectory, activeApplicationIds)
        removeLegacyTeamcityDirectories()
    }

    fun remove(applicationId: String) {
        removeManagedDirectory(applicationDirectory(applicationId), applicationId)
        removeLegacyTeamcityDirectory(applicationId)
    }

    private fun unmanagedDirectoryConflict(
        directory: Path,
        applicationId: String,
        label: String,
    ): String? {
        if (!Files.exists(directory, LinkOption.NOFOLLOW_LINKS)) {
            return null
        }
        if (managedApplicationId(directory) == applicationId) {
            return null
        }
        return "${label}目录已存在且不受生成器管理: $directory"
    }

    private fun publication(
        targetDirectory: Path,
        files: List<GeneratedApplicationFile>,
        applicationId: String,
        role: String,
    ): DirectoryPublication = DirectoryPublication(
        targetDirectory = targetDirectory,
        stagingDirectory = temporaryDirectory(targetDirectory, "$role-staging"),
        backupDirectory = temporaryDirectory(targetDirectory, "$role-backup"),
        files = files,
        applicationId = applicationId,
    )

    private fun preparePublication(publication: DirectoryPublication) {
        Files.createDirectory(publication.stagingDirectory)
        publication.files.sortedBy(GeneratedApplicationFile::filePath).forEach { file ->
            val relativePath = Path.of(file.filePath).normalize()
            require(!relativePath.isAbsolute && !relativePath.startsWith("..")) {
                "生成文件路径必须位于目标目录内: ${file.filePath}"
            }
            val existing = publication.targetDirectory.resolve(relativePath)
            val isDeploymentFile = relativePath.startsWith("$TEAMCITY_DIRECTORY_PREFIX${publication.applicationId}")
            if (isDeploymentFile && Files.isRegularFile(existing, LinkOption.NOFOLLOW_LINKS)) {
                val output = publication.stagingDirectory.resolve(relativePath)
                Files.createDirectories(output.parent)
                Files.copy(existing, output, StandardCopyOption.COPY_ATTRIBUTES)
            } else {
                writeGeneratedFile(publication.stagingDirectory, file)
            }
        }
        preserveDeploymentFiles(publication)
        Files.writeString(
            publication.stagingDirectory.resolve(MARKER_FILE_NAME),
            markerContent(publication.applicationId),
            StandardCharsets.UTF_8,
        )
    }

    private fun preserveDeploymentFiles(publication: DirectoryPublication) {
        val directory = publication.targetDirectory.resolve("$TEAMCITY_DIRECTORY_PREFIX${publication.applicationId}")
        require(!Files.isSymbolicLink(directory)) { "部署配置目录不能是符号链接: $directory" }
        if (!Files.isDirectory(directory, LinkOption.NOFOLLOW_LINKS)) {
            return
        }
        Files.walk(directory).use { paths ->
            paths.forEach { existing ->
                require(!Files.isSymbolicLink(existing)) { "部署配置不能是符号链接: $existing" }
                val output = publication.stagingDirectory.resolve(publication.targetDirectory.relativize(existing))
                if (Files.isRegularFile(existing, LinkOption.NOFOLLOW_LINKS) && !Files.exists(output, LinkOption.NOFOLLOW_LINKS)) {
                    Files.createDirectories(output.parent)
                    Files.copy(existing, output, StandardCopyOption.COPY_ATTRIBUTES)
                }
            }
        }
    }

    private fun writeGeneratedFile(
        stagingDirectory: Path,
        file: GeneratedApplicationFile,
    ) {
        val relativePath = Path.of(file.filePath).normalize()
        require(!relativePath.isAbsolute && !relativePath.startsWith("..")) {
            "生成文件路径必须位于目标目录内: ${file.filePath}"
        }
        val outputFile = stagingDirectory.resolve(relativePath).normalize()
        require(outputFile.startsWith(stagingDirectory)) {
            "生成文件路径越过目标目录: ${file.filePath}"
        }
        Files.createDirectories(outputFile.parent)
        Files.writeString(outputFile, file.content, StandardCharsets.UTF_8)
    }

    private fun replaceManagedDirectory(publication: DirectoryPublication) {
        val targetExists = Files.exists(publication.targetDirectory, LinkOption.NOFOLLOW_LINKS)
        if (targetExists) {
            moveDirectory(publication.targetDirectory, publication.backupDirectory)
        }
        try {
            moveDirectory(publication.stagingDirectory, publication.targetDirectory)
        } catch (error: Exception) {
            if (targetExists && !Files.exists(publication.targetDirectory, LinkOption.NOFOLLOW_LINKS)) {
                moveDirectory(publication.backupDirectory, publication.targetDirectory)
            }
            throw error
        }
    }

    private fun applicationDirectory(applicationId: String): Path {
        require(isValidApplicationId(applicationId)) { "应用标识不合法: $applicationId" }
        return applicationsDirectory.resolve(applicationId).normalize()
    }

    private fun legacyTeamcityDirectory(applicationId: String): Path? {
        require(isValidApplicationId(applicationId)) { "应用标识不合法: $applicationId" }
        return applicationsDirectory.parent
            ?.resolve("$TEAMCITY_DIRECTORY_PREFIX$applicationId")
            ?.normalize()
    }

    private fun temporaryDirectory(targetDirectory: Path, role: String): Path =
        targetDirectory.parent.resolve(".${targetDirectory.fileName}-$role-${UUID.randomUUID()}")

    private fun removeInactiveManagedDirectories(
        directory: Path,
        activeApplicationIds: Set<String>,
        namePrefix: String? = null,
    ) {
        if (!Files.isDirectory(directory, LinkOption.NOFOLLOW_LINKS)) {
            return
        }
        Files.list(directory).use { entries ->
            entries.sorted().forEach { child ->
                if (namePrefix != null && !child.fileName.toString().startsWith(namePrefix)) {
                    return@forEach
                }
                val managedApplicationId = managedApplicationId(child) ?: return@forEach
                if (managedApplicationId !in activeApplicationIds) {
                    deleteDirectory(child)
                }
            }
        }
    }

    private fun removeManagedDirectory(directory: Path, applicationId: String) {
        if (managedApplicationId(directory) == applicationId) {
            deleteDirectory(directory)
        }
    }

    private fun removeLegacyTeamcityDirectory(applicationId: String) {
        val directory = legacyTeamcityDirectory(applicationId) ?: return
        removeManagedDirectory(directory, applicationId)
    }

    private fun removeLegacyTeamcityDirectories() {
        val workspaceDirectory = applicationsDirectory.parent ?: return
        removeInactiveManagedDirectories(workspaceDirectory, emptySet(), TEAMCITY_DIRECTORY_PREFIX)
    }

    private fun managedApplicationId(directory: Path): String? {
        if (!Files.isDirectory(directory, LinkOption.NOFOLLOW_LINKS)) {
            return null
        }
        val markerFile = directory.resolve(MARKER_FILE_NAME)
        if (!Files.isRegularFile(markerFile, LinkOption.NOFOLLOW_LINKS)) {
            return null
        }
        val lines = Files.readAllLines(markerFile, StandardCharsets.UTF_8)
        if (lines.firstOrNull() != MARKER_HEADER) {
            return null
        }
        val applicationIdLine = lines.getOrNull(1)?.takeIf { line -> line.startsWith(APPLICATION_ID_PREFIX) }
            ?: return null
        return applicationIdLine.removePrefix(APPLICATION_ID_PREFIX).takeIf(String::isNotBlank)
    }

    private fun markerContent(applicationId: String): String = """
        $MARKER_HEADER
        $APPLICATION_ID_PREFIX$applicationId
    """.trimIndent() + "\n"

    private fun moveDirectory(source: Path, target: Path) {
        try {
            Files.move(source, target, StandardCopyOption.ATOMIC_MOVE)
        } catch (_: AtomicMoveNotSupportedException) {
            Files.move(source, target)
        }
    }

    private fun deleteDirectory(directory: Path) {
        if (!Files.exists(directory, LinkOption.NOFOLLOW_LINKS)) {
            return
        }
        Files.walk(directory).use { paths ->
            paths.sorted(Comparator.reverseOrder()).forEach(Files::deleteIfExists)
        }
    }
}

private data class DirectoryPublication(
    val targetDirectory: Path,
    val stagingDirectory: Path,
    val backupDirectory: Path,
    val files: List<GeneratedApplicationFile>,
    val applicationId: String,
)

private const val MARKER_FILE_NAME = ".application-shell"
private const val MARKER_HEADER = "generated-by: application-compiler"
private const val APPLICATION_ID_PREFIX = "application-id: "
private const val TEAMCITY_DIRECTORY_PREFIX = ".teamcity-"
