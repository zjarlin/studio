package site.addzero.biz.system.agent.definition

import site.addzero.biz.system.agent.definition.structured.AgentStructuredOutput

/** Studio 可维护的智能体定义设置。 */
data class AgentDefinitionSettingsView(
    val agentCode: String,
    val name: String,
    val modelCode: String,
    val instructions: String,
    val structuredOutput: AgentStructuredOutput,
)

/** Studio 保存智能体定义设置的命令。 */
data class AgentDefinitionSettingsCommand(
    val modelCode: String,
    val instructions: String,
    val structuredOutput: AgentStructuredOutput,
)

/** 管理已保存的智能体定义设置。 */
interface AgentDefinitionSettingsService {
    suspend fun settings(agentCode: String): AgentDefinitionSettingsView

    suspend fun update(
        agentCode: String,
        command: AgentDefinitionSettingsCommand,
    ): AgentDefinitionSettingsView
}
