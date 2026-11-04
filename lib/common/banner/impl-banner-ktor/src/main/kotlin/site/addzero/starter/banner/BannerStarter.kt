package site.addzero.starter.banner

import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import site.addzero.ktor.banner.Banner
import site.addzero.starter.AppStarter

@Module
@Configuration
@ComponentScan("site.addzero.starter.banner")
class BannerStarterKoinModule

/**
 * 启动横幅配置 SPI。
 */
interface BannerConfigSpi {
    val enable: Boolean
    val bannerText: String
    val bannerSubtitle: String
}

/**
 * 从宿主 Ktor 配置映射启动横幅配置。
 */
@Single
class ApplicationConfigBannerConfigSpi(
    private val config: ApplicationConfig,
) : BannerConfigSpi {
    override val enable: Boolean
        get() = config.boolean(BANNER_ENABLED_PATH, true)

    override val bannerText: String
        get() = config.valueOrNull(BANNER_TEXT_PATH)
            ?: config.valueOrNull(APPLICATION_NAME_PATH)
            ?: DEFAULT_BANNER_TEXT

    override val bannerSubtitle: String
        get() = config.valueOrNull(BANNER_SUBTITLE_PATH).orEmpty()

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)

    private fun ApplicationConfig.boolean(path: String, defaultValue: Boolean): Boolean {
        val value = valueOrNull(path) ?: return defaultValue
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }
}

/**
 * 安装 Ktor 启动横幅。
 */
@Named("bannerStarter")
@Single
class BannerStarter(
    private val config: BannerConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 30

    override val enabled: Boolean
        get() = config.enable

    override fun install(target: Application) {
        target.install(Banner) {
            text = config.bannerText
            subtitle = config.bannerSubtitle
        }
    }
}

private const val BANNER_ENABLED_PATH = "app.banner.enabled"
private const val BANNER_TEXT_PATH = "app.banner.text"
private const val BANNER_SUBTITLE_PATH = "app.banner.subtitle"
private const val APPLICATION_NAME_PATH = "app.name"
private const val DEFAULT_BANNER_TEXT = "Application"
