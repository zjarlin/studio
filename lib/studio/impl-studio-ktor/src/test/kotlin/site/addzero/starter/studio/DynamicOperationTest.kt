package site.addzero.starter.studio

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class DynamicOperationTest {
    @Test
    fun `匹配动态 REST 路径参数`() {
        assertEquals(
            mapOf("orderId" to "42"),
            matchOperationPath("/orders/{orderId}/confirm", "/orders/42/confirm"),
        )
        assertNull(matchOperationPath("/orders/{orderId}/confirm", "/orders/42/cancel"))
    }
}
