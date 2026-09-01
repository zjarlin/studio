/*
 * 单次模型调用适配，统一资源关闭、用量统计与阶段事件。
 */
package site.addzero.biz.system.agent.response.execution

import ai.koog.prompt.Prompt
import ai.koog.agents.core.tools.ToolDescriptor
import ai.koog.prompt.executor.llms.MultiLLMPromptExecutor
import ai.koog.prompt.llm.LLModel
import ai.koog.prompt.message.Message
import kotlinx.coroutines.CancellationException
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.definition.prompt.PreparedPromptHistory
import site.addzero.biz.system.agent.definition.prompt.contextWindow
import site.addzero.biz.system.agent.provider.AgentProviderConnection
import site.addzero.biz.system.agent.provider.isEstimatedOpenAIModel
import site.addzero.biz.system.agent.provider.openAIClient

internal data class ModelRunResult(
    val text: String,
    val contextUsage: AgentContextUsage,
    val message: Message.Assistant,
)

internal interface PromptRunner {
    suspend fun executePrompt(
        connection: AgentProviderConnection,
        prompt: Prompt,
        model: LLModel,
        history: PreparedPromptHistory,
        observer: suspend (AgentRunEvent) -> Unit,
        tools: List<ToolDescriptor> = emptyList(),
    ): ModelRunResult
}

/**
 * 统一执行 Koog 模型调用，并收敛 usage、关闭资源和模型阶段事件。
 */
@Single
internal class AgentModelRunner : PromptRunner {
    override suspend fun executePrompt(
        connection: AgentProviderConnection,
        prompt: Prompt,
        model: LLModel,
        history: PreparedPromptHistory,
        observer: suspend (AgentRunEvent) -> Unit,
        tools: List<ToolDescriptor>,
    ): ModelRunResult {
        val executor = MultiLLMPromptExecutor(openAIClient(connection))
        observer(AgentRunEvent(AgentRunPhase.MODEL, AgentRunState.RUNNING, "正在请求模型"))
        return try {
            val response = executor.execute(prompt, model, tools)
            observer(AgentRunEvent(AgentRunPhase.MODEL, AgentRunState.COMPLETED, "模型响应完成"))
            val usage = response.metaInfo
            val inputTokens = usage.inputTokensCount ?: history.estimatedInputTokens
            val outputTokens = usage.outputTokensCount ?: 0
            ModelRunResult(
                text = response.textContent(),
                contextUsage = AgentContextUsage(
                    inputTokens = inputTokens,
                    outputTokens = outputTokens,
                    totalTokens = usage.totalTokensCount ?: (inputTokens + outputTokens),
                    contextWindow = model.contextWindow(),
                    contextWindowEstimated = isEstimatedOpenAIModel(model.id),
                    compactedMessages = history.compactedMessages,
                ),
                message = response,
            )
        } catch (error: CancellationException) {
            observer(AgentRunEvent(AgentRunPhase.MODEL, AgentRunState.CANCELLED, "已取消模型请求"))
            throw error
        } catch (error: Exception) {
            observer(AgentRunEvent(AgentRunPhase.MODEL, AgentRunState.FAILED, "模型请求失败"))
            throw error
        } finally {
            executor.close()
        }
    }

}
