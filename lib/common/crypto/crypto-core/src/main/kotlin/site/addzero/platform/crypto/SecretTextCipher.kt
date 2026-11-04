package site.addzero.platform.crypto

import com.nimbusds.jose.EncryptionMethod
import com.nimbusds.jose.JWEAlgorithm
import com.nimbusds.jose.JWEHeader
import com.nimbusds.jose.JWEObject
import com.nimbusds.jose.Payload
import com.nimbusds.jose.crypto.PasswordBasedDecrypter
import com.nimbusds.jose.crypto.PasswordBasedEncrypter

class SecretTextCipher(secret: String) {
    private val encrypter = PasswordBasedEncrypter(secret, SALT_BYTES, KDF_ITERATIONS)
    private val decrypter = PasswordBasedDecrypter(secret)

    fun encrypt(value: String): String {
        val encrypted = JWEObject(JWE_HEADER, Payload(value))
        encrypted.encrypt(encrypter)
        return encrypted.serialize()
    }

    fun decrypt(value: String): String {
        val encrypted = JWEObject.parse(value)
        require(encrypted.header.algorithm == JWE_ALGORITHM && encrypted.header.encryptionMethod == ENCRYPTION_METHOD) {
            "不支持的密文格式"
        }
        encrypted.decrypt(decrypter)
        return encrypted.payload.toString()
    }

    companion object {
        private const val SALT_BYTES = 16
        private const val KDF_ITERATIONS = 220_000
        private val JWE_ALGORITHM = JWEAlgorithm.PBES2_HS512_A256KW
        private val ENCRYPTION_METHOD = EncryptionMethod.A256GCM
        private val JWE_HEADER = JWEHeader(JWE_ALGORITHM, ENCRYPTION_METHOD)
    }
}
