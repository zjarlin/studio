package site.addzero.starter.studio

import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RestPermission
import site.addzero.studio.runtime.StudioAccessPolicy
import site.addzero.studio.runtime.StudioAccessRequest
import site.addzero.studio.runtime.StudioPermissionPolicy

internal class StudioHostAccessPolicy(
    private val development: Boolean,
    private val tokenService: JwtTokenService,
    private val administratorUserId: Long = 1,
    private val loginOnly: Boolean = false,
) : StudioAccessPolicy, StudioPermissionPolicy {
    override suspend fun isAllowed(request: StudioAccessRequest): Boolean {
        if (development) {
            return true
        }
        // 管理员专属入口：本地管理员凭据与元数据编辑放行范围都只允许超级管理员操作。
        if (request.path.trimEnd('/').let { path -> ADMIN_ONLY_PATHS.any(path::endsWith) }) {
            val principal = request.principal() ?: return false
            return principal.userId == administratorUserId && "super_admin" in principal.roles
        }
        // 登录即访问模式下只校验宿主签发的有效令牌，不要求细粒度 REST 权限。
        if (loginOnly) {
            return request.principal() != null
        }
        val principal = request.principal() ?: return false
        val permission = RestPermission.of(request.method, request.path)
        return principal.permissions.any(permission::isGrantedBy)
    }

    override suspend fun isGranted(request: StudioAccessRequest, permission: String): Boolean {
        if (development) {
            return true
        }
        if (loginOnly) {
            return request.principal() != null
        }
        val principal = request.principal() ?: return false
        val separatorIndex = permission.indexOf(':')
        if (separatorIndex <= 0) {
            return false
        }
        val required = RestPermission.of(
            method = permission.substring(0, separatorIndex),
            routePath = permission.substring(separatorIndex + 1),
        )
        return principal.permissions.any(required::isGrantedBy)
    }

    private fun StudioAccessRequest.principal(): LoginPrincipal? {
        val authorization = headers.entries
            .firstOrNull { (name) -> name.equals(AUTHORIZATION_HEADER, ignoreCase = true) }
            ?.value
            ?.firstOrNull()
            ?: return null
        val token = authorization
            .takeIf { value -> value.startsWith(BEARER_PREFIX, ignoreCase = true) }
            ?.substring(BEARER_PREFIX.length)
            ?.trim()
            ?.takeIf(String::isNotEmpty)
            ?: return null
        return runCatching { tokenService.verifyAccessToken(token) }.getOrNull()
    }
}

private val ADMIN_ONLY_PATHS = listOf(
    "/console/api/administrator",
    "/api/lowcode/editor-grant",
)

private const val AUTHORIZATION_HEADER = "Authorization"
private const val BEARER_PREFIX = "Bearer "
