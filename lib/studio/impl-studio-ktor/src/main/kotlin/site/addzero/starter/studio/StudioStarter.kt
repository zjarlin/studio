package site.addzero.starter.studio

import com.zaxxer.hikari.HikariDataSource
import io.ktor.server.application.Application
import io.ktor.server.application.install
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.ktor.ext.getKoin
import site.addzero.platform.web.JwtTokenService
import site.addzero.security.administration.AdministratorAccountManager
import site.addzero.starter.security.SecurityConfigSpi
import site.addzero.starter.security.UserAuthenticator
import site.addzero.starter.security.resolveUserAuthenticator
import site.addzero.starter.studio.administrator.ConfigurationAdministratorAccount
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseStarter
import site.addzero.starter.web.WebStarter
import site.addzero.starter.web.ApiRoutingConfigSpi
import site.addzero.studio.metadata.StudioMetadataController
import site.addzero.studio.runtime.MetadataContributors
import site.addzero.studio.runtime.GenerationTargetProfiles
import site.addzero.studio.runtime.StudioConfig
import site.addzero.studio.server.DEFAULT_STUDIO_SCHEMA
import site.addzero.studio.server.ApplicationSchemaMigrator
import site.addzero.studio.server.StudioFeature
import site.addzero.studio.server.installStudio

@Module
@Configuration
@ComponentScan("site.addzero.starter.studio")
class StudioStarterKoinModule

@Named("studioStarter")
@Single
class StudioStarter(
    private val config: StudioHostConfigSpi,
    private val dataSource: HikariDataSource,
    private val tokenService: JwtTokenService,
    private val securityConfig: SecurityConfigSpi,
) : AppStarter {
    override val order: Int = 90
    override val dependsOn = setOf(WebStarter::class, DatabaseStarter::class)
    override val enabled: Boolean
        get() = config.enabled

    override fun install(target: Application) {
        val classLoader = target.environment.classLoader
        val contributor = MetadataContributors.uniqueRoot(
            MetadataContributors.load(classLoader),
        )
        val files = ApplicationConfigurationFiles.locate(contributor.id, config.hostApplication)
        val koin = target.getKoin()
        val authentication = resolveUserAuthenticator(securityConfig.providerId, koin.getAll<UserAuthenticator>())
        val administratorAccount = if (!securityConfig.localLoginEnabled) null else when (authentication.id) {
            "environment" -> ConfigurationAdministratorAccount(files, securityConfig)
            else -> koin.getAll<AdministratorAccountManager>().singleOrNull { it.providerId == authentication.id }
        }
        val studioConfig = StudioConfig(
            contributorId = contributor.id,
            applicationId = contributor.id,
            displayName = config.displayName,
            apiBaseUrl = config.apiBaseUrl,
            openApiPath = config.openApiPath,
            editableContributorId = contributor.id,
            editableContributorIds = config.editableContributorIds,
            capabilities = setOf("metadata", "api"),
            hostApplicationConfig = files,
            administratorAccountManager = administratorAccount,
            enabled = true,
        )
        val metadataController = StudioMetadataController(
            dataSource = dataSource,
            schema = DEFAULT_STUDIO_SCHEMA,
            editableContributorId = contributor.id,
            editableContributorIds = config.editableContributorIds,
            targetProfile = GenerationTargetProfiles.load(classLoader),
            onModelSaved = { ApplicationSchemaMigrator(dataSource, DEFAULT_STUDIO_SCHEMA).migrate(contributor.id) },
        )
        val features = target.getKoin().getAll<StudioFeature>()
        val hostPolicy = StudioHostAccessPolicy(
            development = config.development,
            tokenService = tokenService,
            administratorUserId = securityConfig.adminUserId,
            loginOnly = config.loginOnly,
        )
        target.install(StudioProtocolResponse)
        target.installStudio(
            dataSource = dataSource,
            config = studioConfig,
            accessPolicy = hostPolicy,
            permissionPolicy = hostPolicy,
            classLoader = classLoader,
            metadataSchema = DEFAULT_STUDIO_SCHEMA,
            apiControllers = listOf(
                metadataController,
                StudioOpenApiController(koin, koin.get<ApiRoutingConfigSpi>().prefix),
            ),
            features = features,
        )
    }
}
