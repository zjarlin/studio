package site.addzero.biz.system.user

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PasswordHasherTest {
    @Test
    fun `hashes and verifies bcrypt passwords`() {
        val hasher = BCryptPasswordHasher()
        val encoded = hasher.hash("admin123")

        assertNotEquals("admin123", encoded)
        assertTrue(hasher.matches("admin123", encoded))
        assertFalse(hasher.matches("wrong", encoded))
        assertFalse(hasher.matches("admin123", null))
    }
}
