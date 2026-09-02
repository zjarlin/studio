package site.addzero.biz.system.agent.definition.service.impl

import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.definition.AgentDefinitionProvider
import site.addzero.biz.system.agent.definition.structured.ConfiguredStructuredOutputRequest
import site.addzero.biz.system.agent.definition.structured.ConfiguredStructuredOutputService
import site.addzero.biz.system.agent.definition.structured.StructuredOutputAgent
import site.addzero.biz.system.agent.definition.structured.StructuredOutputRequest
import site.addzero.biz.system.agent.provider.AgentProviderConnectionProvider
import site.addzero.platform.core.NotFoundException
import tools.jackson.module.kotlin.jacksonObjectMapper

@Single
internal class ConfiguredStructuredOutputServiceImpl(
    private val definitionProvider: AgentDefinitionProvider,
    private val connectionProvider: AgentProviderConnectionProvider,
    private val structuredOutputAgent: StructuredOutputAgent,
) : ConfiguredStructuredOutputService {
    override suspend fun generate(request: ConfiguredStructuredOutputRequest): Map<String, Any?> {
        val agentCode = request.agentCode.trim()
        require(agentCode.isNotEmpty()) { "智能体编码不能为空" }
        require(request.input.isNotEmpty()) { "结构化生成输入不能为空" }
        val definition = definitionProvider.findEnabled(agentCode)
            ?: throw NotFoundException("结构化输出配置不存在：$agentCode")
        val connection = connectionProvider.current()
        val result = structuredOutputAgent.execute(
            connection = connection,
            request = StructuredOutputRequest(
                messages = emptyList(),
                input = objectMapper.writeValueAsString(request.input),
                modelId = definition.modelCode,
                instructions = definition.instructions,
                output = definition.output,
            ),
            observer = {},
        )
        return result.output
    }

    companion object {
        private val objectMapper = jacksonObjectMapper()
    }
}
