package site.addzero.starter.studio

import site.addzero.studio.runtime.StudioHostApplication
import site.addzero.studio.runtime.StudioHostApplicationUpdate
import site.addzero.studio.runtime.StudioHostConfigEntry
import site.addzero.studio.runtime.StudioHostEnvironment
import java.nio.file.Files
import kotlin.io.path.createDirectories
import kotlin.io.path.writeText
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ApplicationConfigurationFilesTest {
    @Test
    fun `按环境读取关键配置且不暴露敏感默认值`() {
        val store = fixture()

        val application = store.read()
        val development = application.environments.single { it.id == "dev" }
        val production = application.environments.single { it.id == "prod" }

        assertTrue(development.active)
        assertEquals("48080", development.entry("ktor.deployment.port").value)
        assertEquals("jdbc:postgresql://localhost/example", development.entry("app.database.jdbcUrl").value)
        assertNull(development.entry("app.database.password").value)
        assertTrue(development.entry("app.database.password").configured)
        assertFalse(production.entry("app.database.username").configured)
        assertEquals("DB_USERNAME", production.entry("app.database.username").environmentVariable)
    }

    @Test
    fun `只向指定环境写入允许修改的配置`() {
        val store = fixture()

        val application = store.update(
            StudioHostApplicationUpdate(
                environment = "dev",
                values = mapOf(
                    "ktor.deployment.port" to "49000",
                    "app.database.password" to "replacement",
                ),
            ),
        )

        val development = application.environments.single { it.id == "dev" }
        assertEquals("49000", development.entry("ktor.deployment.port").value)
        assertTrue(development.entry("app.database.password").configured)
        assertFailsWith<IllegalArgumentException> {
            store.update(StudioHostApplicationUpdate("dev", mapOf("app.captcha.enabled" to "false")))
        }
        assertFailsWith<IllegalArgumentException> {
            store.update(StudioHostApplicationUpdate("../prod", mapOf("ktor.deployment.port" to "49001")))
        }
    }

    private fun fixture(): ApplicationConfigurationFiles {
        val workingDirectory = Files.createTempDirectory("studio-application-config")
        val resources = workingDirectory.resolve("apps/example-app/src/main/resources")
        resources.resolve("config/dev").createDirectories()
        resources.resolve("config/prod").createDirectories()
        resources.resolve("config/common.yaml").writeText(
            """
            ktor:
              deployment:
                port: "${'$'}PORT:48080"
            app:
              publicBaseUrl: "${'$'}PUBLIC_BASE_URL:http://localhost:48080"
              web:
                apiPrefix: "${'$'}API_PREFIX:/admin-api"
            """.trimIndent(),
        )
        resources.resolve("config/dev/application.yaml").writeText(
            """
            app:
              database:
                jdbcUrl: "${'$'}DB_JDBC_URL:jdbc:postgresql://localhost/example"
                username: "${'$'}DB_USERNAME:postgres"
                password: "${'$'}DB_PASSWORD:development-secret"
              jwt:
                secret: "${'$'}JWT_SECRET:development-jwt"
            """.trimIndent(),
        )
        resources.resolve("config/prod/application.yaml").writeText(
            """
            app:
              database:
                jdbcUrl: "${'$'}DB_JDBC_URL"
                username: "${'$'}DB_USERNAME"
                password: "${'$'}DB_PASSWORD"
              jwt:
                secret: "${'$'}JWT_SECRET"
            """.trimIndent(),
        )
        return ApplicationConfigurationFiles.locate(
            contributorId = "example-app",
            fallback = fallback(),
            workingDirectory = workingDirectory,
        )
    }

    private fun fallback(): StudioHostApplication = StudioHostApplication(
        profile = "dev",
        identityMode = "LOCAL",
        environments = listOf(
            StudioHostEnvironment(
                id = "dev",
                active = true,
                editable = false,
                configuration = listOf(
                    StudioHostConfigEntry(
                        path = "ktor.deployment.port",
                        value = "48080",
                        environmentVariable = "PORT",
                        configured = true,
                    ),
                ),
            ),
        ),
    )

    private fun StudioHostEnvironment.entry(path: String): StudioHostConfigEntry =
        configuration.single { entry -> entry.path == path }
}
