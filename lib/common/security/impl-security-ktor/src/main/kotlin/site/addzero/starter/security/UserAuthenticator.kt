package site.addzero.starter.security

import at.favre.lib.crypto.bcrypt.BCrypt
import org.koin.core.annotation.Single
import org.koin.core.annotation.Named
import site.addzero.platform.core.LoginPrincipal

interface UserAuthenticator {
    /** 宿主配置选择的稳定认证 provider 标识。 */
    val id: String

    suspend fun authenticate(username: String, password: String): LoginPrincipal?

    suspend fun permissionInfo(userId: Long): AuthPermissionInfoResp?
}

/** Shared selection for login and administrative settings. */
fun resolveUserAuthenticator(configuredId: String?, authenticators: List<UserAuthenticator>): UserAuthenticator {
    val id = configuredId ?: if (authenticators.any { it.id == "database" }) "database" else "environment"
    return authenticators.singleOrNull { it.id == id }
        ?: throw IllegalStateException("认证实现 $id 不可用，可用实现: ${authenticators.map(UserAuthenticator::id).sorted().joinToString()}")
}

/** 无数据库基础模式的环境管理员认证器。 */
@Named("environmentUserAuthenticator")
@Single
class EnvironmentUserAuthenticator(
    private val config: SecurityConfigSpi,
) : UserAuthenticator {
    override val id: String = "environment"

    override suspend fun authenticate(username: String, password: String): LoginPrincipal? {
        if (username != config.adminUsername) {
            return null
        }
        val verified = BCrypt.verifyer().verify(password.toCharArray(), config.adminPasswordHash).verified
        if (!verified) {
            return null
        }
        return LoginPrincipal(
            userId = config.adminUserId,
            userType = ADMIN_USER_TYPE,
            tenantId = config.adminTenantId,
            permissions = config.adminPermissions,
            roles = config.adminRoles,
        )
    }

    override suspend fun permissionInfo(userId: Long): AuthPermissionInfoResp? {
        if (userId != config.adminUserId) {
            return null
        }
        return AuthPermissionInfoResp().also { response ->
            response.user = AuthUserInfo(
                id = userId,
                username = config.adminUsername,
                nickname = config.adminUsername,
                tenantId = config.adminTenantId,
            )
            response.roles = config.adminRoles
            response.permissions = config.adminPermissions
        }
    }

    companion object {
        private const val ADMIN_USER_TYPE = 2
    }
}
