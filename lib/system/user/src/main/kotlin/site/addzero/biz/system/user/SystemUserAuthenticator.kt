package site.addzero.biz.system.user

import site.addzero.biz.system.user.generated.constants.UserConstants.LEGACY_ALL_PERMISSION
import site.addzero.biz.system.user.generated.constants.UserConstants.SUPER_ADMIN_ROLE
import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.dto.SystemLoginIdentity
import site.addzero.biz.system.user.generated.dto.SystemPermissionSnapshot
import site.addzero.biz.system.user.generated.service.SystemAuthenticationService
import org.koin.core.annotation.Single
import org.koin.core.annotation.Named
import site.addzero.platform.core.LoginPrincipal
import site.addzero.starter.security.AuthMenu
import site.addzero.starter.security.AuthPermissionInfoResp
import site.addzero.starter.security.AuthUserInfo
import site.addzero.starter.security.UserAuthenticator

/** 使用系统用户聚合实现认证 starter 的 provider。 */
@Named("systemUserAuthenticator")
@Single
class SystemUserAuthenticator(
    private val service: SystemAuthenticationService,
) : UserAuthenticator {
    override val id: String = "database"

    override suspend fun authenticate(username: String, password: String): LoginPrincipal? =
        service.authenticate(username, password)?.toLoginPrincipal()

    override suspend fun permissionInfo(userId: Long): AuthPermissionInfoResp? =
        service.findPermissionSnapshot(userId)?.toAuthPermissionInfo()
}

private fun SystemLoginIdentity.toLoginPrincipal(): LoginPrincipal = LoginPrincipal(
    userId = userId,
    userType = userType,
    tenantId = tenantId,
    permissions = permissions,
    roles = roles,
)

private fun SystemPermissionSnapshot.toAuthPermissionInfo(): AuthPermissionInfoResp =
    AuthPermissionInfoResp().also { response ->
        response.user = user.toAuthUserInfo()
        response.roles = roles
        response.permissions = permissions.withLegacyClientWildcard(roles)
        response.menus = menus.map { menu -> menu.toAuthMenu(root = true) }
    }

internal fun Set<String>.withLegacyClientWildcard(roles: Set<String>): Set<String> =
    if (SUPER_ADMIN_ROLE in roles) this + LEGACY_ALL_PERMISSION else this

private fun SystemUser.toAuthUserInfo(): AuthUserInfo = AuthUserInfo(
    id = id,
    username = username,
    nickname = nickname.orEmpty(),
    tenantId = tenantId,
    depts = depts.map { department -> department.name.orEmpty() },
    deptIds = depts.map { department -> department.id.toString() },
    email = email,
    avatar = avatar.orEmpty(),
)

private fun SystemMenu.toAuthMenu(root: Boolean = false): AuthMenu = AuthMenu(
    id = id.toString(),
    name = name,
    path = path.normalizedMenuPath(root),
    component = component,
    componentName = componentName,
    icon = icon.orEmpty(),
    visible = visible ?: true,
    keepAlive = keepAlive ?: true,
    alwaysShow = alwaysShow ?: false,
    parentId = parent?.id?.toString() ?: "0",
    // 客户端要靠 type 区分目录/页面/按钮（权限树的 children 不携带层级语义时尤其关键）。
    type = type,
    status = status,
    sort = sort,
    children = children.map { child -> child.toAuthMenu() },
)

private fun String?.normalizedMenuPath(root: Boolean): String {
    val value = this?.trim().orEmpty()
    if (!root || value.isEmpty() || value.startsWith("/") || value.contains("://")) {
        return value
    }
    return "/$value"
}
