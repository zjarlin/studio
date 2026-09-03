package site.addzero.starter.security

import io.ktor.server.application.Application
import io.ktor.server.config.ApplicationConfig
import io.ktor.server.routing.routing
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.ktor.ext.getKoin
import site.addzero.platform.cache.KeyValueCacheStore
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configureTenantContextValidation
import site.addzero.starter.AppStarter
import site.addzero.starter.web.ApiRoutingConfigSpi
import site.addzero.starter.web.WebStarter
import site.addzero.starter.web.installApiControllers

@Module
@Configuration
@ComponentScan("site.addzero.starter.security")
class SecurityStarterKoinModule {
    @Single
    fun jwtSettings(config: SecurityConfigSpi): JwtSettings = config.jwtSettings

    @Single
    fun jwtTokenService(
        settings: JwtSettings,
        cacheStores: List<KeyValueCacheStore>,
    ): JwtTokenService {
        require(cacheStores.size <= 1) { "令牌会话撤销只允许一个缓存实现" }
        return JwtTokenService(settings, revocationCache = cacheStores.singleOrNull())
    }
}

/**
 * 安全 starter 配置 SPI。
 */
interface SecurityConfigSpi {
    val providerId: String?
    val tokenValidationEnabled: Boolean
    val restPermissionValidationEnabled: Boolean
    val localLoginEnabled: Boolean
    val jwtSettings: JwtSettings
    val adminUsername: String
    val adminPasswordHash: String
    val adminUserId: Long
    val adminTenantId: Long?
    val adminPermissions: Set<String>
    val adminRoles: Set<String>

    val developmentPrincipal: LoginPrincipal?
        get() = if (tokenValidationEnabled) {
            null
        } else {
            LoginPrincipal(
                userId = adminUserId,
                userType = DEVELOPMENT_ADMIN_USER_TYPE,
                tenantId = adminTenantId,
                permissions = adminPermissions,
                roles = adminRoles,
            )
        }
}

/**
 * 从宿主 Ktor 配置映射安全 starter 配置。
 */
@Single
class ApplicationConfigSecurityConfigSpi(
    private val config: ApplicationConfig,
) : SecurityConfigSpi {
    override val providerId: String?
        get() = config.valueOrNull("app.authentication.provider")

    override val tokenValidationEnabled: Boolean
        get() = config.boolean(TOKEN_VALIDATION_PATH, true)

    override val restPermissionValidationEnabled: Boolean
        get() = config.boolean(REST_PERMISSION_VALIDATION_PATH, true)

    override val localLoginEnabled: Boolean
        get() = config.valueOrNull("app.identity.mode") != EXTERNAL_JWT_IDENTITY_MODE

    override val jwtSettings: JwtSettings
        get() = JwtSettings(secret = config.required("app.jwt.secret"))

    override val adminUsername: String
        get() = config.valueOrNull("app.admin.username") ?: "admin"

    override val adminPasswordHash: String
        get() = config.required("app.admin.passwordHash")

    override val adminUserId: Long
        get() = config.valueOrNull("app.admin.userId")?.toLong() ?: 1L

    override val adminTenantId: Long?
        get() = config.valueOrNull("app.admin.tenantId")?.toLong()

    override val adminPermissions: Set<String>
        get() = config.csv("app.admin.permissions", setOf("*:*"))

    override val adminRoles: Set<String>
        get() = config.csv("app.admin.roles", setOf("super_admin"))

    private fun ApplicationConfig.required(path: String): String =
        valueOrNull(path) ?: throw IllegalStateException("配置 $path 不能为空")

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf { value -> value.isNotEmpty() }

    private fun ApplicationConfig.boolean(path: String, defaultValue: Boolean): Boolean {
        return booleanOrNull(path) ?: defaultValue
    }

    private fun ApplicationConfig.booleanOrNull(path: String): Boolean? {
        val value = valueOrNull(path) ?: return null
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }

    private fun ApplicationConfig.csv(path: String, defaultValue: Set<String>): Set<String> {
        val value = valueOrNull(path) ?: return defaultValue
        return value.split(',')
            .map(String::trim)
            .filter(String::isNotEmpty)
            .toSet()
    }
}

/**
 * 统一安装身份认证、权限判断和租户上下文校验。
 */
@Named("securityStarter")
@Single
class SecurityStarter(
    private val config: SecurityConfigSpi,
    private val authenticationRequestVerification: AuthenticationRequestVerification,
    private val tokenService: JwtTokenService,
    private val apiRoutingConfig: ApiRoutingConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 20

    override val dependsOn = setOf(WebStarter::class)

    override fun install(target: Application) {
        val koin = target.getKoin()
        val authenticators = koin.getAll<UserAuthenticator>()
        val authenticator = resolveAuthenticator(authenticators)
        val databaseAuthenticationAvailable = authenticators.any { candidate ->
            candidate.id == DATABASE_PROVIDER_ID
        }

        target.configureTenantContextValidation()
        target.configureJwtAuthentication(
            tokenService = tokenService,
            restPermissionValidationEnabled = config.restPermissionValidationEnabled,
            restPermissionPathPrefix = apiRoutingConfig.prefix.value,
            developmentPrincipal = config.developmentPrincipal,
        )
        target.routing {
            installWebSocketController(config.tokenValidationEnabled)
            installApiControllers(apiRoutingConfig.prefix) {
                context(authenticator, tokenService, authenticationRequestVerification) {
                    installAuthenticationController(config.localLoginEnabled)
                }
                if (!databaseAuthenticationAvailable) {
                    installBasicSystemController()
                }
            }
        }
    }

    private fun resolveAuthenticator(authenticators: List<UserAuthenticator>): UserAuthenticator {
        val configuredId = config.providerId
        if (configuredId != null) {
            return authenticators.singleOrNull { authenticator -> authenticator.id == configuredId }
                ?: throw IllegalStateException(
                    "认证实现 $configuredId 不可用，可用实现: ${authenticators.map(UserAuthenticator::id).sorted().joinToString()}",
                )
        }
        val defaultId = if (authenticators.any { authenticator -> authenticator.id == DATABASE_PROVIDER_ID }) {
            DATABASE_PROVIDER_ID
        } else {
            ENVIRONMENT_PROVIDER_ID
        }
        return authenticators.single { authenticator -> authenticator.id == defaultId }
    }
}

private const val DEVELOPMENT_ADMIN_USER_TYPE = 2
private const val DATABASE_PROVIDER_ID = "database"
private const val ENVIRONMENT_PROVIDER_ID = "environment"
private const val EXTERNAL_JWT_IDENTITY_MODE = "EXTERNAL_JWT"
private const val TOKEN_VALIDATION_PATH = "app.security.tokenValidation"
private const val REST_PERMISSION_VALIDATION_PATH = "app.security.restPermissionValidation"
