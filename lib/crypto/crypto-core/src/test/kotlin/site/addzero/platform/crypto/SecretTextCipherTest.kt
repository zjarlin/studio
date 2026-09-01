package site.addzero.platform.crypto

import com.nimbusds.jose.EncryptionMethod
import com.nimbusds.jose.JWEAlgorithm
import com.nimbusds.jose.JWEObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class SecretTextCipherTest {
    private val cipher = SecretTextCipher("test-secret-must-have-at-least-32-characters")

    @Test
    fun `encrypts text as authenticated JWE`() {
        val plainText = "sensitive-value"

        val first = cipher.encrypt(plainText)
        val second = cipher.encrypt(plainText)
        val parsed = JWEObject.parse(first)

        assertNotEquals(first, second)
        assertFalse(first.contains(plainText))
        assertEquals(JWEAlgorithm.PBES2_HS512_A256KW, parsed.header.algorithm)
        assertEquals(EncryptionMethod.A256GCM, parsed.header.encryptionMethod)
        assertEquals(plainText, cipher.decrypt(first))
        assertEquals(plainText, cipher.decrypt(second))
    }

    @Test
    fun `rejects modified ciphertext`() {
        val encrypted = cipher.encrypt("sensitive-value")
        val segments = encrypted.split('.').toMutableList()
        val authenticationTag = segments.last()
        segments[segments.lastIndex] =
            (if (authenticationTag.first() == 'A') "B" else "A") + authenticationTag.drop(1)
        val tampered = segments.joinToString(".")

        assertThrows(Exception::class.java) { cipher.decrypt(tampered) }
    }
}
