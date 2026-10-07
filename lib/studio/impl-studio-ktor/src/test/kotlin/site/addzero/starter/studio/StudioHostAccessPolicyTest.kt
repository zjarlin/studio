package site.addzero.starter.studio

import kotlinx.coroutines.runBlocking
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.studio.runtime.StudioAccessRequest
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class StudioHostAccessPolicyTest {
    private val tokenService = JwtTokenService(
        JwtSettings(secret = "example-secret-with-at-least-32-characters"),
    )

    @Test
    fun `production administrator settings require the configured administrator`() = runBlocking {
        val policy = StudioHostAccessPolicy(false, tokenService)
        val path = "/console/api/administrator"
        fun token(id: Long, roles: Set<String>) = tokenService.issue(LoginPrincipal(id, 2, 1, setOf("*:*"), roles)).accessToken
        assertFalse(policy.isAllowed(request(path = path)))
        assertFalse(policy.isAllowed(request("Bearer ${token(1, emptySet())}", path = path)))
        assertFalse(policy.isAllowed(request("Bearer ${token(2, setOf("super_admin"))}", path = path)))
        assertTrue(policy.isAllowed(request("Bearer ${token(1, setOf("super_admin"))}", "PUT", path)))
    }

    @Test
    fun `元数据放行范围只允许超级管理员读写`() = runBlocking {
        val policy = StudioHostAccessPolicy(false, tokenService)
        val path = "/studio/api/lowcode/editor-grant"
        fun token(id: Long, roles: Set<String>) =
            tokenService.issue(LoginPrincipal(id, 2, 1, setOf("*:*"), roles)).accessToken
        val superAdmin = "Bearer ${token(1, setOf("super_admin"))}"

        // 未登录与普通管理员都不能改写放行范围。
        assertFalse(policy.isAllowed(request(path = path)))
        assertFalse(policy.isAllowed(request("Bearer ${token(2, setOf("super_admin"))}", path = path)))
        assertFalse(policy.isAllowed(request("Bearer ${token(1, emptySet())}", path = path)))
        // 超级管理员读写都放行。
        assertTrue(policy.isAllowed(request(superAdmin, "GET", path)))
        assertTrue(policy.isAllowed(request(superAdmin, "PUT", path)))
    }

    @Test
    fun `开发环境不要求令牌`() = runBlocking {
        val policy = StudioHostAccessPolicy(development = true, tokenService = tokenService)

        assertTrue(policy.isAllowed(request()))
    }

    @Test
    fun `生产环境只接受宿主签发的 access token`() = runBlocking {
        val policy = StudioHostAccessPolicy(development = false, tokenService = tokenService)
        val unauthorizedToken = tokenService.issue(
            LoginPrincipal(
                userId = 1,
                userType = 1,
                tenantId = null,
                permissions = emptySet(),
                roles = emptySet(),
            ),
        ).accessToken
        val authorizedToken = tokenService.issue(
            LoginPrincipal(
                userId = 2,
                userType = 1,
                tenantId = null,
                permissions = setOf("*:*"),
                roles = emptySet(),
            ),
        ).accessToken

        assertFalse(policy.isAllowed(request()))
        assertFalse(policy.isAllowed(request("Bearer invalid")))
        assertFalse(policy.isAllowed(request("Bearer $unauthorizedToken")))
        assertTrue(policy.isAllowed(request("Bearer $authorizedToken")))
    }

    @Test
    fun `登录即访问模式只要求有效令牌`() = runBlocking {
        val policy = StudioHostAccessPolicy(
            development = false,
            tokenService = tokenService,
            loginOnly = true,
        )
        val sessionToken = tokenService.issue(
            LoginPrincipal(
                userId = 9,
                userType = 1,
                tenantId = null,
                permissions = emptySet(),
                roles = emptySet(),
            ),
        ).accessToken

        assertFalse(policy.isAllowed(request()))
        assertFalse(policy.isAllowed(request("Bearer invalid")))
        assertTrue(policy.isAllowed(request("Bearer $sessionToken")))
        assertTrue(
            policy.isAllowed(
                request("Bearer $sessionToken", method = "POST", path = "/studio/api/lowcode/model/page"),
            ),
        )
        assertTrue(policy.isGranted(request("Bearer $sessionToken"), "POST:/studio/api/lowcode/model/page"))
    }

    @Test
    fun `Studio 访问复用宿主 REST 通配语义`() = runBlocking {
        val policy = StudioHostAccessPolicy(development = false, tokenService = tokenService)
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 3,
                userType = 1,
                tenantId = null,
                permissions = setOf(
                    "POST:/console/api/reports/*/publication",
                ),
                roles = emptySet(),
            ),
        ).accessToken
        val request = request("Bearer $token")

        assertTrue(
            policy.isAllowed(
                request(
                    authorization = "Bearer $token",
                    method = "POST",
                    path = "/console/api/reports/example/publication",
                ),
            ),
        )
        assertFalse(
            policy.isAllowed(
                request(
                    authorization = "Bearer $token",
                    method = "POST",
                    path = "/console/api/reports",
                ),
            ),
        )
    }

    @Test
    fun `目录权限复用宿主 REST 通配语义`() = runBlocking {
        val policy = StudioHostAccessPolicy(development = false, tokenService = tokenService)
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 4,
                userType = 1,
                tenantId = null,
                permissions = setOf("POST:/console/api/reports/*/publication"),
                roles = emptySet(),
            ),
        ).accessToken
        val request = request("Bearer $token", method = "GET", path = "/console/api/catalog")

        assertTrue(policy.isGranted(request, "POST:/console/api/reports/*/publication"))
        assertFalse(policy.isGranted(request, "POST:/console/api/reports"))
    }

    private fun request(
        authorization: String? = null,
        method: String = "GET",
        path: String = "/studio/config",
    ): StudioAccessRequest = StudioAccessRequest(
        method = method,
        path = path,
        headers = authorization?.let { value -> mapOf("authorization" to listOf(value)) }.orEmpty(),
    )
}
