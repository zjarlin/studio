package site.addzero.starter.studio

import io.ktor.server.config.MapApplicationConfig
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class StudioHostConfigTest {
    @Test
    fun `开发环境默认启用并使用宿主 API 前缀`() {
        val config = ApplicationConfigStudioHostConfig(
            MapApplicationConfig(
                "app.profile.active" to "dev",
                "app.name" to "Example Application",
                "app.web.apiPrefix" to "/admin-api/",
                "app.identity.mode" to "LOCAL",
                "app.database.jdbcUrl" to "jdbc:postgresql://localhost/example",
                "app.database.password" to "not-for-the-client",
                "app.security.tokenValidation" to "false",
                "app.jwt.secret" to "not-for-the-client",
                "ktor.deployment.port" to "48080",
                "ktor.application.modules.0" to "example.ApplicationKt.module",
            ),
        )

        assertTrue(config.enabled)
        assertTrue(config.development)
        assertEquals("Example Application", config.displayName)
        assertEquals("/admin-api", config.apiBaseUrl)
        assertEquals("/v3/api-docs", config.openApiPath)
        assertEquals("dev", config.hostApplication.profile)
        assertEquals("LOCAL", config.hostApplication.identityMode)
        val environment = config.hostApplication.environments.single()
        assertTrue(environment.active)
        assertFalse(environment.editable)
        assertEquals(
            "jdbc:postgresql://localhost/example",
            environment.configuration.single { it.path == "app.database.jdbcUrl" }.value,
        )
        assertEquals(
            null,
            environment.configuration.single { it.path == "app.database.password" }.value,
        )
        assertTrue(environment.configuration.single { it.path == "app.jwt.secret" }.sensitive)
        assertTrue(environment.configuration.none { it.path == "app.security.tokenValidation" })
    }

    @Test
    fun `额外可编辑 contributor 默认空并可显式放行`() {
        val defaulted = ApplicationConfigStudioHostConfig(
            MapApplicationConfig("app.profile.active" to "prod"),
        )
        val configured = ApplicationConfigStudioHostConfig(
            MapApplicationConfig(
                "app.profile.active" to "prod",
                "app.studio.editableContributors" to " iot , system-agent ,, ",
            ),
        )
        val blank = ApplicationConfigStudioHostConfig(
            MapApplicationConfig(
                "app.profile.active" to "prod",
                "app.studio.editableContributors" to "   ",
            ),
        )

        assertTrue(defaulted.editableContributorIds.isEmpty())
        assertEquals(setOf("iot", "system-agent"), configured.editableContributorIds)
        assertTrue(blank.editableContributorIds.isEmpty())
    }

    @Test
    fun `生产环境默认不安装但可显式启用`() {
        val disabled = ApplicationConfigStudioHostConfig(
            MapApplicationConfig("app.profile.active" to "prod"),
        )
        val enabled = ApplicationConfigStudioHostConfig(
            MapApplicationConfig(
                "app.profile.active" to "prod",
                "app.studio.enabled" to "true",
            ),
        )

        assertFalse(disabled.enabled)
        assertTrue(enabled.enabled)
        assertFalse(enabled.development)
    }
}
