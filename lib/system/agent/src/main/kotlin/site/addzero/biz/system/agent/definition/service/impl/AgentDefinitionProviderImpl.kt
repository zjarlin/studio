package site.addzero.biz.system.agent.definition.service.impl

import site.addzero.biz.system.agent.definition.toDefinition

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.definition.AgentDefinition
import site.addzero.biz.system.agent.definition.AgentDefinitionProvider
import site.addzero.biz.system.agent.definition.generated.entity.*

@Single
class AgentDefinitionProviderImpl(
    private val sqlClient: KSqlClient,
) : AgentDefinitionProvider {
    override suspend fun findEnabled(code: String): AgentDefinition? = withContext(Dispatchers.IO) {
        sqlClient.createQuery(StoredAgentDefinition::class) {
            where(table.agentCode eq code.trim())
            where(table.status eq 1)
            select(table.fetchBy { allScalarFields() })
        }.fetchOneOrNull()?.toDefinition()
    }
}
