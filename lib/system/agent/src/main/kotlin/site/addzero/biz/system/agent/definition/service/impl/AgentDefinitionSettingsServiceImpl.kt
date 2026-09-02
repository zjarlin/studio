package site.addzero.biz.system.agent.definition.service.impl

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.definition.AgentDefinitionSettingsCommand
import site.addzero.biz.system.agent.definition.AgentDefinitionSettingsService
import site.addzero.biz.system.agent.definition.AgentDefinitionSettingsView
import site.addzero.biz.system.agent.definition.generated.entity.*
import site.addzero.platform.core.NotFoundException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction

@Single
internal class AgentDefinitionSettingsServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
) : AgentDefinitionSettingsService {
    override suspend fun settings(agentCode: String): AgentDefinitionSettingsView = withContext(Dispatchers.IO) {
        requireDefinition(agentCode).toSettings()
    }

    override suspend fun update(
        agentCode: String,
        command: AgentDefinitionSettingsCommand,
    ): AgentDefinitionSettingsView = transaction {
        val current = requireDefinition(agentCode)
        val normalized = command.normalized()
        val entity = StoredAgentDefinition(current) {
            modelCode = normalized.modelCode
            instructions = normalized.instructions
            structuredOutput = normalized.structuredOutput
        }
        val saved = sqlClient.save(entity, SaveMode.UPDATE_ONLY).modifiedEntity
        saved.toSettings()
    }

    private fun requireDefinition(agentCode: String): StoredAgentDefinition {
        val normalized = agentCode.trim()
        if (normalized.isEmpty()) {
            throw ValidationException("智能体标识不能为空")
        }
        return sqlClient.createQuery(StoredAgentDefinition::class) {
            where(table.agentCode eq normalized)
            select(table.fetchBy { allScalarFields() })
        }.fetchOneOrNull() ?: throw NotFoundException("结构化输出配置不存在：$normalized")
    }
}

internal fun AgentDefinitionSettingsCommand.normalized(): AgentDefinitionSettingsCommand {
    val modelCode = modelCode.trim()
    val instructions = instructions.trim()
    val outputName = structuredOutput.name.trim()
    if (modelCode.isEmpty()) {
        throw ValidationException("请选择模型")
    }
    if (instructions.isEmpty()) {
        throw ValidationException("系统提示词不能为空")
    }
    if (!OUTPUT_NAME.matches(outputName)) {
        throw ValidationException("输出名称必须是 1 到 64 位英文、数字、下划线或连字符")
    }
    if (structuredOutput.schema["type"] != "object") {
        throw ValidationException("输出 Schema 根节点 type 必须是 object")
    }
    val output = structuredOutput.copy(
        name = outputName,
        description = structuredOutput.description?.trim()?.ifEmpty { null },
        strict = true,
    )
    return copy(modelCode = modelCode, instructions = instructions, structuredOutput = output)
}

private fun StoredAgentDefinition.toSettings(): AgentDefinitionSettingsView = AgentDefinitionSettingsView(
    agentCode = agentCode,
    name = name,
    modelCode = modelCode,
    instructions = instructions,
    structuredOutput = structuredOutput,
)

private val OUTPUT_NAME = Regex("[A-Za-z_][A-Za-z0-9_-]{0,63}")
