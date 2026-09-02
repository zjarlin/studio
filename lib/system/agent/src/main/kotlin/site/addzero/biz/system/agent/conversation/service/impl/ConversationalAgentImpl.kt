/*
 * 普通对话 SPI 的模型实现与纯文本历史投影。
 */
package site.addzero.biz.system.agent.conversation.service.impl

import site.addzero.biz.system.agent.conversation.*

import kotlinx.coroutines.CancellationException
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.response.execution.AgentExecutionErrorCode
import site.addzero.biz.system.agent.response.execution.AgentExecutionException
import site.addzero.biz.system.agent.response.execution.AgentRunEvent
import site.addzero.biz.system.agent.response.execution.AgentRunPhase
import site.addzero.biz.system.agent.response.execution.AgentRunState
import site.addzero.biz.system.agent.response.execution.PromptRunner
import site.addzero.biz.system.agent.definition.prompt.PreparedPromptHistory
import site.addzero.biz.system.agent.definition.prompt.contextWindow
import site.addzero.biz.system.agent.definition.prompt.outputLimit
import site.addzero.biz.system.agent.definition.prompt.preparePromptHistory
import site.addzero.biz.system.agent.provider.AgentProviderConnection
import site.addzero.biz.system.agent.provider.resolveOpenAIModel

/**
 * 不注入宿主业务提示词的 Koog 普通对话实现。
 */
@Single
internal class ConversationalAgentImpl(
    private val modelRunner: PromptRunner,
) : ConversationalAgent {
    override suspend fun respond(
        connection: AgentProviderConnection,
        request: ConversationalRequest,
        observer: suspend (AgentRunEvent) -> Unit,
    ): ConversationalResult {
        require(request.input.isNotBlank()) { "消息内容不能为空" }
        observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.RUNNING, "正在处理对话"))

        val model = resolveOpenAIModel(request.modelId)
        val history = preparePromptHistory(
            messages = request.messages.dropLast(1).map(AgentMessage::conversationProjection),
            input = request.input,
            contextWindow = model.contextWindow(),
            maxOutputTokens = model.outputLimit(),
        )
        emitCompactionEvents(history, observer)
        val conversationPrompt = buildConversationPrompt(
            model = model,
            history = history,
            input = request.input,
            reasoningEffort = request.reasoningEffort,
            instructions = request.instructions,
        )

        return try {
            val modelResult = modelRunner.executePrompt(
                connection = connection,
                prompt = conversationPrompt,
                model = model,
                history = history,
                observer = observer,
            )
            observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.COMPLETED, "回复已生成"))
            ConversationalResult(
                text = modelResult.text,
                contextUsage = modelResult.contextUsage,
            )
        } catch (error: CancellationException) {
            observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.CANCELLED, "已取消对话处理"))
            throw error
        } catch (error: Exception) {
            observer(AgentRunEvent(AgentRunPhase.AGENT, AgentRunState.FAILED, "回复生成失败"))
            throw AgentExecutionException(
                code = AgentExecutionErrorCode.MODEL_REQUEST_FAILED,
                clientMessage = "模型请求失败，请稍后重试；持续失败时请检查模型和连接配置。",
                cause = error,
            )
        }
    }
}

private suspend fun emitCompactionEvents(
    history: PreparedPromptHistory,
    observer: suspend (AgentRunEvent) -> Unit,
) {
    if (history.compactedMessages == 0) return
    observer(AgentRunEvent(AgentRunPhase.COMPACTION, AgentRunState.RUNNING, "正在压缩较早的会话上下文"))
    observer(
        AgentRunEvent(
            AgentRunPhase.COMPACTION,
            AgentRunState.COMPLETED,
            "已压缩 ${history.compactedMessages} 条历史消息",
        ),
    )
}
