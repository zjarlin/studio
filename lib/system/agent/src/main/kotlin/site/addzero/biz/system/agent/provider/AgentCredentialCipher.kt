package site.addzero.biz.system.agent.provider

import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.conversation.AgentCredentialCipher
import site.addzero.platform.crypto.SecretTextCipher
import site.addzero.platform.web.JwtSettings

/** 使用宿主安全密钥保护 Agent 凭据。 */
@Single
class JwtAgentCredentialCipher(
    jwtSettings: JwtSettings,
) : AgentCredentialCipher {
    private val cipher = SecretTextCipher(jwtSettings.secret)
    private val legacyDecryptor = LegacyAgentCredentialDecryptor(jwtSettings.secret)

    override fun encrypt(value: String): String = cipher.encrypt(value)

    override fun decrypt(value: String): String =
        if (legacyDecryptor.supports(value)) legacyDecryptor.decrypt(value) else cipher.decrypt(value)
}
