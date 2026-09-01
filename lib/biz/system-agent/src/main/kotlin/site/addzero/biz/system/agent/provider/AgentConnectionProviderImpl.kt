package site.addzero.biz.system.agent.provider

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.conversation.AgentCredentialCipher
import site.addzero.biz.system.agent.provider.generated.entity.*
import site.addzero.platform.core.ValidationException

@Single
internal class AgentConnectionProviderImpl(
    private val sqlClient: KSqlClient,
    private val credentialCipher: AgentCredentialCipher,
) : AgentProviderConnectionProvider {
    override suspend fun current(): AgentProviderConnection = withContext(Dispatchers.IO) {
        val settings = sqlClient.createQuery(StoredAgentProviderSettings::class) {
            where(table.providerCode eq PROVIDER_CODE)
            select(table.fetchBy { allScalarFields() })
        }.fetchOneOrNull()
            ?: throw ValidationException("请先在智能体设置中保存 API Key 和 Base URL")
        AgentProviderConnection(
            apiKey = credentialCipher.decrypt(settings.encryptedApiKey),
            baseUrl = settings.baseUrl,
        )
    }
}

private const val PROVIDER_CODE = "openai"
