package site.addzero.biz.system.user.generated.service

import site.addzero.biz.system.user.*

import site.addzero.biz.system.user.generated.constants.UserConstants.ADMIN_USER_TYPE
import site.addzero.biz.system.user.generated.constants.UserConstants.AUTH_LOGIN_USER_DISABLED
import site.addzero.biz.system.user.generated.constants.UserConstants.ENABLED_STATUS
import site.addzero.biz.system.user.generated.constants.UserConstants.MENU_TYPE_BUTTON
import site.addzero.biz.system.user.generated.constants.UserConstants.SUPER_ADMIN_ROLE
import site.addzero.biz.system.user.generated.constants.UserConstants.WILDCARD_PERMISSION
import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.dto.SystemLoginIdentity
import site.addzero.biz.system.user.generated.dto.SystemPermissionSnapshot
import site.addzero.biz.system.user.generated.service.PasswordHasher
import site.addzero.biz.system.user.generated.service.SystemAuthenticationService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ne
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.platform.core.BusinessException

/** 基于 Jimmer 的系统用户认证与权限聚合服务。 */
@Single
class SystemAuthenticationServiceImpl(
    private val sqlClient: KSqlClient,
    private val passwordHasher: PasswordHasher,
) : SystemAuthenticationService {
    override suspend fun authenticate(
        username: String,
        password: String,
    ): SystemLoginIdentity? = withContext(Dispatchers.IO) {
        val user = findUserByUsername(username) ?: return@withContext null
        if (!passwordHasher.matches(password, user.password)) {
            return@withContext null
        }
        if (user.status != ENABLED_STATUS) {
            throw BusinessException(AUTH_LOGIN_USER_DISABLED, "登录失败，账号被禁用")
        }
        val roleCodes = user.roleCodes()
        SystemLoginIdentity(
            userId = user.id,
            userType = ADMIN_USER_TYPE,
            tenantId = user.tenantId,
            permissions = findLoginPermissionCodes(user, roleCodes),
            roles = roleCodes,
        )
    }

    override suspend fun findPermissionSnapshot(userId: Long): SystemPermissionSnapshot? =
        withContext(Dispatchers.IO) {
            val user = sqlClient.findById(AUTH_USER_FETCHER, userId) ?: return@withContext null
            val roleCodes = user.roleCodes()
            SystemPermissionSnapshot(
                user = user,
                roles = roleCodes,
                permissions = findPermissionCodes(user, roleCodes),
                menus = findRouteMenus(user, roleCodes),
            )
        }

    private fun findUserByUsername(username: String): SystemUser? =
        sqlClient.createQuery(SystemUser::class) {
            where(table.username eq username)
            select(table.fetch(AUTH_USER_FETCHER))
        }.execute().firstOrNull()

    private fun SystemUser.roleCodes(): Set<String> =
        roles.mapTo(linkedSetOf()) { role -> role.code }

    private fun findPermissionCodes(
        user: SystemUser,
        roleCodes: Set<String>,
    ): Set<String> {
        if (SUPER_ADMIN_ROLE in roleCodes) {
            return sqlClient.createQuery(SystemMenu::class) {
                where(table.status eq ENABLED_STATUS)
                select(table.permission)
            }.execute().asSequence().flatMap(::normalizedPermissions).toSet()
        }
        return user.roles.asSequence()
            .flatMap { role -> role.menus.asSequence() }
            .filter { menu -> menu.status == ENABLED_STATUS }
            .flatMap { menu -> normalizedPermissions(menu.permission) }
            .toSet()
    }

    private fun findLoginPermissionCodes(
        user: SystemUser,
        roleCodes: Set<String>,
    ): Set<String> = if (SUPER_ADMIN_ROLE in roleCodes) {
        setOf(WILDCARD_PERMISSION)
    } else {
        findPermissionCodes(user, roleCodes)
    }

    private fun findRouteMenus(
        user: SystemUser,
        roleCodes: Set<String>,
    ): List<SystemMenu> {
        val allRouteMenus = sqlClient.createQuery(SystemMenu::class) {
            where(table.type ne MENU_TYPE_BUTTON)
            orderBy(table.sort.asc(), table.id.asc())
            select(table.fetch(AUTH_MENU_FETCHER))
        }.execute()
        val enabledIds = enabledMenuIds(allRouteMenus).toSet()
        val allowedIds = if (SUPER_ADMIN_ROLE in roleCodes) {
            allRouteMenus.mapTo(hashSetOf(), SystemMenu::id)
        } else {
            user.roles.asSequence()
                .flatMap { role -> role.menus.asSequence() }
                .filter { menu -> menu.type != MENU_TYPE_BUTTON }
                .mapTo(hashSetOf(), SystemMenu::id)
        }
        return buildAuthorizedMenuTree(allRouteMenus, allowedIds, enabledIds)
    }
}

private fun normalizedPermissions(permission: String?): Sequence<String> =
    permission.orEmpty()
        .lineSequence()
        .map(String::trim)
        .filter(String::isNotEmpty)

private val AUTH_USER_FETCHER: Fetcher<SystemUser> = newFetcher(SystemUser::class).by {
    allScalarFields()
    depts {
        name()
    }
    roles {
        code()
        menus {
            allScalarFields()
            parent()
        }
    }
}
private val AUTH_MENU_FETCHER: Fetcher<SystemMenu> = newFetcher(SystemMenu::class).by {
    allScalarFields()
    parent()
}
