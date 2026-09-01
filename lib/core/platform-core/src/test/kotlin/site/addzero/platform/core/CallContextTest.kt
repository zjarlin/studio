package site.addzero.platform.core

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class CallContextTest {
    @Test
    fun `访问租户默认与登录主体所属租户一致`() {
        val principal = principal(tenantId = 9L)

        val context = CallContext(principal)

        assertEquals(9L, context.visitTenantId)
    }

    @Test
    fun `跨租户代访问保留登录主体所属租户`() {
        val principal = principal(tenantId = 9L)

        val context = CallContext(principal, visitTenantId = 10L)

        assertEquals(9L, context.principal?.tenantId)
        assertEquals(10L, context.visitTenantId)
    }

    private fun principal(tenantId: Long) = LoginPrincipal(
        userId = 7L,
        userType = 1,
        tenantId = tenantId,
        permissions = emptySet(),
        roles = emptySet(),
    )
}
