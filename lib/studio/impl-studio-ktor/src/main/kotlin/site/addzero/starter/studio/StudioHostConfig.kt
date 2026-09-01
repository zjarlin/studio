package site.addzero.starter.studio

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.Single

interface StudioHostConfigSpi {
    val enabled: Boolean
    val development: Boolean
    val displayName: String
    val apiBaseUrl: String
    val openApiPath: String
}

@Single
class ApplicationConfigStudioHostConfig(
    config: ApplicationConfig,
) : StudioHostConfigSpi {
    override val development: Boolean = config.value("app.profile.active") == "dev"
    override val enabled: Boolean = config.boolean("app.studio.enabled", development)
    override val displayName: String = config.value("app.name") ?: "Application"
    override val apiBaseUrl: String = config.value("app.web.apiPrefix")
        ?.normalizePath()
        ?: "/"
    override val openApiPath: String = "/v3/api-docs"

    private fun ApplicationConfig.boolean(path: String, defaultValue: Boolean): Boolean {
        val configured = value(path) ?: return defaultValue
        return configured.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }

    private fun ApplicationConfig.value(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)

    private fun String.normalizePath(): String {
        val value = if (startsWith('/')) this else "/$this"
        return value.trimEnd('/').ifEmpty { "/" }
    }
}
