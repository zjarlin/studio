package site.addzero.biz.site.common

import org.junit.jupiter.api.Assertions.assertDoesNotThrow
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException

class SiteTextValidationTest {
    @Test
    fun `accepts text at database column limit`() {
        assertDoesNotThrow { requireTextLength("字段", "x".repeat(128), 128) }
    }

    @Test
    fun `rejects text beyond database column limit as validation error`() {
        assertThrows(ValidationException::class.java) {
            requireTextLength("字段", "x".repeat(129), 128)
        }
    }

    @Test
    fun `measures the normalized value written to storage`() {
        assertDoesNotThrow { requireTextLength("字段", "  ${"x".repeat(128)}  ", 128) }
    }
}
