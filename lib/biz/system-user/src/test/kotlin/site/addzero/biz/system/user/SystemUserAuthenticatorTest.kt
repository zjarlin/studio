package site.addzero.biz.system.user

import site.addzero.biz.system.user.generated.dto.SystemLoginIdentity
import site.addzero.biz.system.user.generated.dto.SystemPermissionSnapshot
import site.addzero.biz.system.user.generated.service.SystemAuthenticationService
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import kotlinx.coroutines.runBlocking

class SystemUserAuthenticatorTest {
    @Test
    fun `将数据库用户身份映射为通用认证主体`() = runBlocking {
        val authenticator = SystemUserAuthenticator(RecordingSystemAuthenticationService())

        val principal = authenticator.authenticate("admin", "password")

        assertEquals("database", authenticator.id)
        assertEquals(7L, principal?.userId)
        assertEquals(setOf("GET:/system/user/**"), principal?.permissions)
    }

    @Test
    fun `权限信息为超级管理员补充旧客户端通配符`() {
        val permissions = setOf("GET:/system/user/**")

        assertEquals(
            setOf("GET:/system/user/**", "*:*:*"),
            permissions.withLegacyClientWildcard(setOf("super_admin")),
        )
        assertEquals(
            permissions,
            permissions.withLegacyClientWildcard(setOf("common")),
        )
    }
}

private class RecordingSystemAuthenticationService : SystemAuthenticationService {
    override suspend fun authenticate(username: String, password: String): SystemLoginIdentity = SystemLoginIdentity(
        userId = 7,
        userType = 2,
        tenantId = 3,
        permissions = setOf("GET:/system/user/**"),
        roles = setOf("admin"),
    )

    override suspend fun findPermissionSnapshot(userId: Long): SystemPermissionSnapshot? = null
}
