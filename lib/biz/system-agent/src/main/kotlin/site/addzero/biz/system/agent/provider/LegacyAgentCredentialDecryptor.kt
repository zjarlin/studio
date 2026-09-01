package site.addzero.biz.system.agent.provider

import com.nimbusds.jose.EncryptionMethod
import com.nimbusds.jose.JWEAlgorithm
import com.nimbusds.jose.JWEHeader
import com.nimbusds.jose.crypto.DirectDecrypter
import com.nimbusds.jose.util.Base64URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import javax.crypto.spec.SecretKeySpec

internal class LegacyAgentCredentialDecryptor(secret: String) {
    private val key = SecretKeySpec(
        MessageDigest.getInstance("SHA-256").digest((KEY_CONTEXT + secret).toByteArray(StandardCharsets.UTF_8)),
        "AES",
    )
    private val decrypter = DirectDecrypter(key)

    fun supports(value: String): Boolean = value.startsWith("$FORMAT_VERSION.")

    fun decrypt(value: String): String {
        val segments = value.split('.')
        require(segments.size == 3 && segments[0] == FORMAT_VERSION) { "不支持的凭据密文格式" }

        val cipherAndTag = Base64URL(segments[2]).decode()
        require(cipherAndTag.size >= AUTH_TAG_BYTES) { "不支持的凭据密文格式" }
        val tagOffset = cipherAndTag.size - AUTH_TAG_BYTES
        val plainText = decrypter.decrypt(
            JWE_HEADER,
            null,
            Base64URL(segments[1]),
            Base64URL.encode(cipherAndTag.copyOfRange(0, tagOffset)),
            Base64URL.encode(cipherAndTag.copyOfRange(tagOffset, cipherAndTag.size)),
            KEY_CONTEXT.toByteArray(StandardCharsets.UTF_8),
        )
        return plainText.toString(StandardCharsets.UTF_8)
    }

    companion object {
        private const val FORMAT_VERSION = "v1"
        private const val KEY_CONTEXT = "platform-agent-provider-credential"
        private const val AUTH_TAG_BYTES = 16
        private val JWE_HEADER = JWEHeader(JWEAlgorithm.DIR, EncryptionMethod.A256GCM)
    }
}
