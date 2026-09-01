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
            ),
        )

        assertTrue(config.enabled)
        assertTrue(config.development)
        assertEquals("Example Application", config.displayName)
        assertEquals("/admin-api", config.apiBaseUrl)
        assertEquals("/v3/api-docs", config.openApiPath)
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
