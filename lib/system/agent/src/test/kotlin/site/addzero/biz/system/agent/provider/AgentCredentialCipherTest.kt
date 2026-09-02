package site.addzero.biz.system.agent.provider

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.platform.web.JwtSettings

class AgentCredentialCipherTest {
    private val cipher = JwtAgentCredentialCipher(
        JwtSettings("test-secret-must-have-at-least-32-characters"),
    )

    @Test
    fun `encrypts provider credentials with a random authenticated nonce`() {
        val apiKey = "sk-test-sensitive-value"

        val first = cipher.encrypt(apiKey)
        val second = cipher.encrypt(apiKey)

        assertNotEquals(first, second)
        assertFalse(first.contains(apiKey))
        assertEquals(apiKey, cipher.decrypt(first))
        assertEquals(apiKey, cipher.decrypt(second))
    }

    @Test
    fun `rejects modified ciphertext`() {
        val encrypted = cipher.encrypt("sk-test-sensitive-value")
        val segments = encrypted.split('.').toMutableList()
        val authenticationTag = segments.last()
        segments[segments.lastIndex] =
            (if (authenticationTag.first() == 'A') "B" else "A") + authenticationTag.drop(1)
        val tampered = segments.joinToString(".")

        assertThrows(Exception::class.java) { cipher.decrypt(tampered) }
    }

    @Test
    fun `decrypts legacy provider credentials`() {
        assertEquals("sk-legacy-sensitive-value", cipher.decrypt(LEGACY_CIPHERTEXT))
    }

    companion object {
        private const val LEGACY_CIPHERTEXT =
            "v1.AAECAwQFBgcICQoL.0Pig_avtEj97zOnzGgRMjfY6WSgYqURHP8tnT9D6tUkgC0P3ccaDO-I"
    }
}
