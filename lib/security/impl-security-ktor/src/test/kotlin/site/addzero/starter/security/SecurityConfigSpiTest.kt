package site.addzero.starter.security

import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class SecurityConfigSpiTest {
    @Test
    fun `认证配置使用安全默认值`() {
        val config = ApplicationConfigSecurityConfigSpi(
            MapApplicationConfig(
                "app.jwt.secret" to "test-secret-must-have-at-least-32-characters",
                "app.admin.passwordHash" to "password-hash",
            ),
        )

        assertEquals(true, config.tokenValidationEnabled)
        assertEquals(true, config.restPermissionValidationEnabled)
        assertNull(config.developmentPrincipal)
        assertEquals(true, config.localLoginEnabled)
        assertEquals("admin", config.adminUsername)
        assertEquals(1L, config.adminUserId)
        assertNull(config.adminTenantId)
        assertEquals(setOf("*:*"), config.adminPermissions)
        assertEquals(setOf("super_admin"), config.adminRoles)
    }

    @Test
    fun `外部 JWT 身份模式关闭应用本地登录`() {
        val config = ApplicationConfigSecurityConfigSpi(
            MapApplicationConfig(
                "app.identity.mode" to "EXTERNAL_JWT",
                "app.jwt.secret" to "test-secret-must-have-at-least-32-characters",
                "app.admin.passwordHash" to "password-hash",
            ),
        )

        assertEquals(false, config.localLoginEnabled)
    }

    @Test
    fun `开发环境仅关闭 REST 权限校验`() {
        val config = ApplicationConfigSecurityConfigSpi(
            MapApplicationConfig(
                "app.jwt.secret" to "test-secret-must-have-at-least-32-characters",
                "app.admin.passwordHash" to "password-hash",
                "app.security.restPermissionValidation" to "false",
            ),
        )

        assertEquals(true, config.tokenValidationEnabled)
        assertEquals(false, config.restPermissionValidationEnabled)
        assertNull(config.developmentPrincipal)
    }

    @Test
    fun `令牌校验开关独立生成开发主体`() {
        val config = ApplicationConfigSecurityConfigSpi(
            MapApplicationConfig(
                "app.jwt.secret" to "test-secret-must-have-at-least-32-characters",
                "app.admin.passwordHash" to "password-hash",
                "app.security.tokenValidation" to "false",
            ),
        )

        assertEquals(false, config.tokenValidationEnabled)
        assertEquals(true, config.restPermissionValidationEnabled)
        assertEquals(1L, config.developmentPrincipal?.userId)
        assertEquals(setOf("*:*"), config.developmentPrincipal?.permissions)
    }

    @Test
    fun `缺少 JWT 密钥时认证配置失败`() {
        val config = ApplicationConfigSecurityConfigSpi(
            MapApplicationConfig("app.admin.passwordHash" to "password-hash"),
        )

        val error = assertThrows(IllegalStateException::class.java) {
            config.jwtSettings
        }

        assertEquals("配置 app.jwt.secret 不能为空", error.message)
    }

}
