package site.addzero.starter.studio

import io.ktor.server.config.ApplicationConfig
import org.koin.core.annotation.Single
import site.addzero.studio.runtime.STUDIO_HOST_CONFIG_KEYS
import site.addzero.studio.runtime.StudioHostApplication
import site.addzero.studio.runtime.StudioHostConfigEntry
import site.addzero.studio.runtime.StudioHostEnvironment

interface StudioHostConfigSpi {
    val enabled: Boolean
    val development: Boolean
    val loginOnly: Boolean
    val displayName: String
    val apiBaseUrl: String
    val openApiPath: String
    /** 管理员显式放行的额外可编辑 contributor；默认空，仅宿主自身可编辑。 */
    val editableContributorIds: Set<String>
    val hostApplication: StudioHostApplication
}

@Single
class ApplicationConfigStudioHostConfig(
    config: ApplicationConfig,
) : StudioHostConfigSpi {
    override val development: Boolean = config.value("app.profile.active") == "dev"
    override val enabled: Boolean = config.boolean("app.studio.enabled", development)
    override val loginOnly: Boolean = config.boolean("app.studio.loginOnly", false)
    override val editableContributorIds: Set<String> =
        config.value("app.studio.editableContributors")
            ?.split(',')
            ?.map(String::trim)
            ?.filter(String::isNotEmpty)
            ?.toSet()
            .orEmpty()
    override val displayName: String = config.value("app.name") ?: "Application"
    override val apiBaseUrl: String = config.value("app.web.apiPrefix")
        ?.normalizePath()
        ?: "/"
    override val openApiPath: String = "/v3/api-docs"
    override val hostApplication: StudioHostApplication = StudioHostApplication(
        profile = config.value("app.profile.active") ?: "default",
        identityMode = config.value("app.identity.mode") ?: "EXTERNAL_JWT",
        environments = listOf(
            StudioHostEnvironment(
                id = config.value("app.profile.active") ?: "default",
                active = true,
                editable = false,
                configuration = config.hostConfiguration(),
            ),
        ),
    )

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

private fun ApplicationConfig.hostConfiguration(): List<StudioHostConfigEntry> = buildList {
    STUDIO_HOST_CONFIG_KEYS.forEach { key ->
        val value = propertyOrNull(key.path)?.getString()?.trim()?.takeIf(String::isNotEmpty)
        add(
            StudioHostConfigEntry(
                path = key.path,
                value = value.takeUnless { key.sensitive },
                sensitive = key.sensitive,
                environmentVariable = key.environmentVariable,
                configured = value != null,
            ),
        )
    }
}
