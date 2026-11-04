package site.addzero.platform.core

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CommonResultTest {
    @Test
    fun `成功响应保持旧协议字段`() {
        val result = CommonResult.success("ok")

        assertEquals(0, result.code)
        assertEquals("", result.msg)
        assertEquals("ok", result.data)
    }

    @Test
    fun `错误响应拒绝成功码`() {
        assertThrows(IllegalArgumentException::class.java) {
            CommonResult.error<Unit>(0, "错误")
        }
    }
}
