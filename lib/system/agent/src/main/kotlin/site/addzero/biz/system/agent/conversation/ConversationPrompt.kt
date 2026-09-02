package site.addzero.biz.system.agent.conversation

import ai.koog.prompt.Prompt
import ai.koog.prompt.dsl.prompt
import ai.koog.prompt.llm.LLModel
import ai.koog.prompt.params.LLMParams
import site.addzero.biz.system.agent.definition.prompt.PreparedPromptHistory
import site.addzero.biz.system.agent.definition.prompt.buildOpenAIParams
import site.addzero.biz.system.agent.definition.prompt.outputLimit
import site.addzero.biz.system.agent.definition.prompt.promptText
import site.addzero.biz.system.agent.response.execution.AgentReasoningEffort

internal fun buildConversationPrompt(
    model: LLModel,
    history: PreparedPromptHistory,
    input: String,
    reasoningEffort: AgentReasoningEffort?,
    instructions: String? = null,
    schema: LLMParams.Schema? = null,
): Prompt = prompt(
    id = "conversation",
    params = buildOpenAIParams(
        model = model,
        maxOutputTokens = model.outputLimit(),
        schema = schema,
        reasoningEffort = reasoningEffort,
    ),
) {
    instructions?.takeIf(String::isNotBlank)?.let { value -> system(value) }
    history.summary?.let { summary ->
        system("早期会话已压缩为以下上下文：\n$summary")
    }
    history.messages.forEach { message ->
        val content = message.promptText()
        if (content.isNotBlank()) {
            when (message.role) {
                AgentMessageRole.user -> user(content)
                AgentMessageRole.assistant -> assistant(content)
            }
        }
    }
    user(input)
}

internal fun AgentMessage.conversationProjection(): AgentMessage = copy(
    parts = parts.filter { part -> part.type == "text" },
)
