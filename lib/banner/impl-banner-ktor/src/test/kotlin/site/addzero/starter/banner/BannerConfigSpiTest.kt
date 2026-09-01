package site.addzero.starter.banner

import io.ktor.server.application.pluginOrNull
import io.ktor.server.config.MapApplicationConfig
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.ktor.banner.Banner

class BannerConfigSpiTest {
    @Test
    fun `横幅使用中性默认配置`() {
        val config = ApplicationConfigBannerConfigSpi(MapApplicationConfig())

        assertEquals(true, config.enable)
        assertEquals("Application", config.bannerText)
        assertEquals("", config.bannerSubtitle)
    }

    @Test
    fun `宿主可以覆盖横幅配置`() {
        val config = ApplicationConfigBannerConfigSpi(
            MapApplicationConfig(
                "app.name" to "Example",
                "app.banner.enabled" to "false",
                "app.banner.text" to "Demo",
                "app.banner.subtitle" to "Local",
            ),
        )

        assertEquals(false, config.enable)
        assertEquals("Demo", config.bannerText)
        assertEquals("Local", config.bannerSubtitle)
    }

    @Test
    fun `横幅标题默认复用应用名称`() {
        val config = ApplicationConfigBannerConfigSpi(
            MapApplicationConfig("app.name" to "Example"),
        )

        assertEquals("Example", config.bannerText)
    }

    @Test
    fun `横幅拒绝非法开关`() {
        val config = ApplicationConfigBannerConfigSpi(
            MapApplicationConfig("app.banner.enabled" to "maybe"),
        )

        assertThrows(IllegalStateException::class.java) { config.enable }
    }

    @Test
    fun `横幅 starter 安装 Ktor 插件`() = testApplication {
        application {
            val config = object : BannerConfigSpi {
                override val enable: Boolean = true
                override val bannerText: String = "Demo"
                override val bannerSubtitle: String = "Test"
            }

            BannerStarter(config).install(this)

            assertNotNull(pluginOrNull(Banner))
        }
    }
}
