package site.addzero.application.compiler

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path

class ApplicationWorkspaceTest {
    @TempDir
    lateinit var temporaryDirectory: Path

    @Test
    fun `发布应用和 TeamCity 目录并替换旧产物`() {
        val workspace = ApplicationWorkspace(temporaryDirectory.resolve("apps"))

        workspace.publish(compilation("official", "first"))
        workspace.publish(compilation("official", "second"))

        val applicationDirectory = temporaryDirectory.resolve("apps/official")
        val teamcityDirectory = applicationDirectory.resolve(".teamcity-official")
        assertEquals("second", Files.readString(applicationDirectory.resolve("module.yaml")))
        assertEquals("pipeline-first", Files.readString(teamcityDirectory.resolve("settings.kts")))
        assertTrue(Files.readString(applicationDirectory.resolve(".application-shell")).contains("application-id: official"))
    }

    @Test
    fun `部署配置只补缺失文件并保留人工修改和新增文件`() {
        val workspace = ApplicationWorkspace(temporaryDirectory.resolve("apps"))
        workspace.publish(compilation("example", "first"))
        val directory = temporaryDirectory.resolve("apps/example/.teamcity-example")
        Files.writeString(directory.resolve("settings.kts"), "custom settings")
        Files.writeString(directory.resolve("README.md"), "custom instructions")
        val updated = compilation("example", "second").copy(
            teamcityFiles = listOf(
                GeneratedApplicationFile("settings.kts", "new settings"),
                GeneratedApplicationFile("docker-compose.yml", "new compose"),
            ),
        )
        workspace.publish(updated)
        Files.writeString(directory.resolve("docker-compose.yml"), "custom compose")
        workspace.publish(updated)
        assertEquals("custom settings", Files.readString(directory.resolve("settings.kts")))
        assertEquals("custom compose", Files.readString(directory.resolve("docker-compose.yml")))
        assertEquals("custom instructions", Files.readString(directory.resolve("README.md")))
        Files.delete(directory.resolve("docker-compose.yml"))
        workspace.publish(updated)
        assertEquals("new compose", Files.readString(directory.resolve("docker-compose.yml")))
    }

    @Test
    fun `发布允许下划线的应用标识`() {
        val workspace = ApplicationWorkspace(temporaryDirectory.resolve("apps"))

        workspace.publish(compilation("example_service", "generated"))

        val applicationDirectory = temporaryDirectory.resolve("apps/example_service")
        assertEquals("generated", Files.readString(applicationDirectory.resolve("module.yaml")))
        assertTrue(Files.exists(applicationDirectory.resolve(".teamcity-example_service/settings.kts")))
    }

    @Test
    fun `拒绝覆盖手写应用目录`() {
        val applicationsDirectory = temporaryDirectory.resolve("apps")
        val serverDirectory = applicationsDirectory.resolve("server")
        Files.createDirectories(serverDirectory)
        Files.writeString(serverDirectory.resolve("module.yaml"), "handwritten")
        val workspace = ApplicationWorkspace(applicationsDirectory)

        val error = assertThrows(IllegalStateException::class.java) {
            workspace.publish(compilation("server", "generated"))
        }

        assertTrue(error.message.orEmpty().contains("不受生成器管理"))
        assertEquals("handwritten", Files.readString(serverDirectory.resolve("module.yaml")))
    }

    @Test
    fun `拒绝格式错误的生成标记`() {
        val applicationDirectory = temporaryDirectory.resolve("apps/example")
        Files.createDirectories(applicationDirectory)
        Files.writeString(applicationDirectory.resolve(".application-shell"), "generated-by: application-compiler\nexample\n")
        val workspace = ApplicationWorkspace(temporaryDirectory.resolve("apps"))

        val error = assertThrows(IllegalStateException::class.java) {
            workspace.publish(compilation("example", "generated"))
        }

        assertTrue(error.message.orEmpty().contains("不受生成器管理"))
    }

    @Test
    fun `保留应用目录外的手写 TeamCity 目录`() {
        val teamcityDirectory = temporaryDirectory.resolve(".teamcity-example")
        Files.createDirectories(teamcityDirectory)
        Files.writeString(teamcityDirectory.resolve("settings.kts"), "handwritten")
        val workspace = ApplicationWorkspace(temporaryDirectory.resolve("apps"))

        workspace.publish(compilation("example", "generated"))

        assertEquals("handwritten", Files.readString(teamcityDirectory.resolve("settings.kts")))
        assertTrue(Files.exists(temporaryDirectory.resolve("apps/example/.teamcity-example/settings.kts")))
    }

    @Test
    fun `同步时只清理不再启用的受管目录`() {
        val applicationsDirectory = temporaryDirectory.resolve("apps")
        val handwrittenDirectory = applicationsDirectory.resolve("server")
        val handwrittenTeamcityDirectory = temporaryDirectory.resolve(".teamcity-manual")
        Files.createDirectories(handwrittenDirectory)
        Files.writeString(handwrittenDirectory.resolve("module.yaml"), "handwritten")
        Files.createDirectories(handwrittenTeamcityDirectory)
        Files.writeString(handwrittenTeamcityDirectory.resolve("settings.kts"), "handwritten")
        val workspace = ApplicationWorkspace(applicationsDirectory)
        workspace.publish(compilation("obsolete", "old"))

        workspace.synchronize(listOf(compilation("official", "active")))

        assertFalse(Files.exists(applicationsDirectory.resolve("obsolete")))
        assertTrue(Files.exists(applicationsDirectory.resolve("official/module.yaml")))
        assertTrue(Files.exists(applicationsDirectory.resolve("official/.teamcity-official/settings.kts")))
        assertTrue(Files.exists(handwrittenDirectory.resolve("module.yaml")))
        assertTrue(Files.exists(handwrittenTeamcityDirectory.resolve("settings.kts")))
    }

    @Test
    fun `同步时清理旧版根级受管 TeamCity 目录`() {
        val legacyDirectory = temporaryDirectory.resolve(".teamcity-example")
        Files.createDirectories(legacyDirectory)
        Files.writeString(
            legacyDirectory.resolve(".application-shell"),
            "generated-by: application-compiler\napplication-id: example\n",
        )
        val workspace = ApplicationWorkspace(temporaryDirectory.resolve("apps"))

        workspace.synchronize(listOf(compilation("example", "active")))

        assertFalse(Files.exists(legacyDirectory))
        assertTrue(Files.exists(temporaryDirectory.resolve("apps/example/.teamcity-example/settings.kts")))
    }

    private fun compilation(applicationId: String, moduleContent: String) = ApplicationCompilation(
        applicationId = applicationId,
        files = listOf(GeneratedApplicationFile("module.yaml", moduleContent)),
        teamcityFiles = listOf(GeneratedApplicationFile("settings.kts", "pipeline-$moduleContent")),
    )
}
