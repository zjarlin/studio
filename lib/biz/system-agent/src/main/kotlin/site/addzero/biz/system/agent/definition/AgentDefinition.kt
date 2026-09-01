/*
 * 可版本化的智能体定义及其发现 SPI，不包含执行器实现。
 */
package site.addzero.biz.system.agent.definition

import site.addzero.biz.system.agent.definition.structured.AgentStructuredOutput
import site.addzero.biz.system.agent.definition.generated.entity.StoredAgentDefinition

/**
 * 可跨宿主复用的智能体定义。
 */
data class AgentDefinition(
    val code: String,
    val name: String,
    val modelCode: String,
    val instructions: String,
    val toolCodes: List<String> = emptyList(),
    val temperature: Double? = null,
    val maxOutputTokens: Int? = null,
    val output: AgentStructuredOutput,
    val version: Int = 1,
    val description: String? = null,
)

/**
 * 智能体定义发现接口。
 */
fun interface AgentDefinitionProvider {
    suspend fun findEnabled(code: String): AgentDefinition?
}

internal fun StoredAgentDefinition.toDefinition(): AgentDefinition = AgentDefinition(
    code = agentCode,
    name = name,
    modelCode = modelCode,
    instructions = instructions,
    toolCodes = toolCodes,
    temperature = temperature,
    maxOutputTokens = maxOutputTokens,
    output = structuredOutput,
    version = version,
    description = description,
)
