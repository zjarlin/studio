package site.addzero.biz.system.agent.provider

import ai.koog.prompt.executor.clients.openai.OpenAIModels
import ai.koog.prompt.executor.clients.openai.OpenAIChatParams
import ai.koog.prompt.executor.clients.openai.OpenAIResponsesParams
import ai.koog.prompt.llm.LLMCapability
import ai.koog.prompt.message.Message
import ai.koog.prompt.params.LLMParams
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.conversation.AgentMessageRole
import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.conversation.AgentMessagePart
import site.addzero.biz.system.agent.conversation.buildConversationPrompt
import site.addzero.biz.system.agent.conversation.conversationProjection
import site.addzero.biz.system.agent.response.execution.AgentExecutionErrorCode
import site.addzero.biz.system.agent.response.execution.AgentExecutionException
import site.addzero.biz.system.agent.response.execution.AgentModelRunner
import site.addzero.biz.system.agent.definition.prompt.buildOpenAIParams
import site.addzero.biz.system.agent.definition.prompt.contextWindow
import site.addzero.biz.system.agent.definition.prompt.outputLimit
import site.addzero.biz.system.agent.definition.prompt.preparePromptHistory
import site.addzero.biz.system.agent.definition.structured.AgentStructuredOutput
import site.addzero.biz.system.agent.definition.service.impl.StructuredOutputAgentImpl
import site.addzero.biz.system.agent.definition.structured.buildStructuredOutputPrompt
import site.addzero.biz.system.agent.definition.structured.resultOutput

class OpenAIModelResolutionTest {
    @Test
    fun `resolves known model with Koog endpoint capabilities`() {
        val model = resolveOpenAIModel("gpt-5-mini")

        assertEquals(OpenAIModels.Chat.GPT5Mini, model)
        assertTrue(model.supports(LLMCapability.OpenAIEndpoint.Responses))
    }

    @Test
    fun `declares tool capability for compatible custom models`() {
        // 非内置模型默认只声明 Completion，会让带工具的请求直接失败。
        val model = resolveOpenAIModel("qwen3-max")

        assertTrue(model.supports(LLMCapability.Tools))
        assertTrue(model.supports(LLMCapability.ToolChoice))
        assertTrue(model.supports(LLMCapability.Completion))
    }

    @Test
    fun `routes compatible custom model through chat completions endpoint`() {
        val model = resolveOpenAIModel("provider-chat-model")

        assertEquals("provider-chat-model", model.id)
        assertTrue(model.supports(LLMCapability.OpenAIEndpoint.Completions))
        assertFalse(model.supports(LLMCapability.OpenAIEndpoint.Responses))
        assertTrue(model.supports(LLMCapability.Temperature))
        assertTrue(model.supports(LLMCapability.Completion))
        assertFalse(model.supports(LLMCapability.Schema.JSON.Standard))
        assertTrue(isEstimatedOpenAIModel(model.id))
    }

    @Test
    fun `builds endpoint-specific parameters`() {
        val schema = LLMParams.Schema.JSON.Standard("result", Json.parseToJsonElement("{}").jsonObject)

        val compatibleParams = buildOpenAIParams(
            model = resolveOpenAIModel("provider-chat-model"),
            maxOutputTokens = 1_024,
            schema = schema,
            reasoningEffort = null,
        )
        val knownModelParams = buildOpenAIParams(
            model = resolveOpenAIModel("gpt-5-mini"),
            maxOutputTokens = 1_024,
            schema = schema,
            reasoningEffort = null,
        )

        assertTrue(compatibleParams is OpenAIChatParams)
        assertTrue(knownModelParams is OpenAIResponsesParams)
        assertNull(compatibleParams.schema)
        assertEquals(schema, knownModelParams.schema)
    }

    @Test
    fun `adds json schema instructions for compatible models without native structured output`() {
        val model = resolveOpenAIModel("provider-chat-model")
        val input = "生成订单元数据"
        val history = preparePromptHistory(
            messages = emptyList(),
            input = input,
            contextWindow = model.contextWindow(),
            maxOutputTokens = model.outputLimit(),
        )

        val metadataPrompt = buildStructuredOutputPrompt(
            model = model,
            history = history,
            input = input,
            output = resultOutput(),
            reasoningEffort = null,
        )

        val systemText = metadataPrompt.messages
            .filterIsInstance<Message.System>()
            .joinToString("\n") { message -> message.textContent() }
        assertTrue(systemText.contains("JSON Schema"))
        assertTrue(systemText.contains("\"result\""))
        assertNull(metadataPrompt.params.schema)
    }

    @Test
    fun `maps invalid structured model output to a safe agent error`() {
        val agent = StructuredOutputAgentImpl(AgentModelRunner())

        val error = assertThrows(AgentExecutionException::class.java) {
            agent.parseAndValidate("你好", resultOutput())
        }

        assertEquals(AgentExecutionErrorCode.INVALID_STRUCTURED_OUTPUT, error.code)
        assertEquals(
            "当前模型未返回有效的结构化结果，请重试或切换支持结构化输出的模型。",
            error.clientMessage,
        )
        assertFalse(error.message.orEmpty().contains("Unrecognized token"))
        assertTrue(error.cause?.message.orEmpty().contains("Unrecognized token"))
    }

    @Test
    fun `ordinary conversation prompt has no default system message or output schema`() {
        val model = resolveOpenAIModel("provider-chat-model")
        val previousMessage = AgentMessage(
            id = "previous-assistant-message",
            role = AgentMessageRole.assistant,
            parts = listOf(
                AgentMessagePart(
                    type = "data-metadata",
                    data = mapOf("summary" to "must-not-leak-into-conversation"),
                ),
                AgentMessagePart(type = "text", text = "hello"),
            ),
        )
        val history = preparePromptHistory(
            messages = listOf(previousMessage.conversationProjection()),
            input = "hi",
            contextWindow = model.contextWindow(),
            maxOutputTokens = model.outputLimit(),
        )

        val conversationPrompt = buildConversationPrompt(
            model = model,
            history = history,
            input = "hi",
            reasoningEffort = null,
        )

        assertFalse(conversationPrompt.messages.any { message -> message is Message.System })
        assertNull(conversationPrompt.params.schema)
        assertEquals(listOf("hello", "hi"), conversationPrompt.messages.map(Message::textContent))
    }

    @Test
    fun `compacts oldest messages and preserves recent history within context budget`() {
        val messages = (1..8).map { index ->
            AgentMessage(
                id = "message-$index",
                role = if (index % 2 == 0) AgentMessageRole.assistant else AgentMessageRole.user,
                parts = listOf(AgentMessagePart(type = "text", text = "message-$index ".repeat(220))),
            )
        }

        val prepared = preparePromptHistory(
            messages = messages,
            input = "生成模型元数据",
            contextWindow = 4_096,
            maxOutputTokens = 1_024,
        )

        assertTrue(prepared.compactedMessages > 0)
        assertTrue(prepared.summary!!.contains("message-1"))
        assertEquals("message-8", prepared.messages.last().id)
        assertEquals(messages.size, prepared.compactedMessages + prepared.messages.size)
    }

    @Test
    fun `keeps complete history when it fits context budget`() {
        val messages = listOf(
            AgentMessage(
                id = "message-1",
                role = AgentMessageRole.user,
                parts = listOf(AgentMessagePart(type = "text", text = "创建订单模型")),
            ),
        )

        val prepared = preparePromptHistory(
            messages = messages,
            input = "增加状态字段",
            contextWindow = 128_000,
            maxOutputTokens = 8_192,
        )

        assertEquals(messages, prepared.messages)
        assertEquals(0, prepared.compactedMessages)
        assertEquals(null, prepared.summary)
    }

    @Test
    fun `accepts compatible model response with only ids`() {
        val response = Json.parseToJsonElement(
            """{"data":[{"id":"provider-chat-model"},{"id":"gpt-5-mini"}]}""",
        ).jsonObject

        val ids = parseOpenAIModelIds(response)

        assertEquals(listOf("provider-chat-model", "gpt-5-mini"), ids)
    }

    @Test
    fun `normalizes official responses instructions string for Koog 1 1 1`() {
        val normalized = normalizeResponsesApiPayload(
            """{"id":"response-id","instructions":"Follow the schema","output":[],"text":null}""",
        )

        assertEquals(
            """{"id":"response-id","instructions":["Follow the schema"],"output":[],"text":{}}""",
            normalized,
        )
    }

    @Test
    fun `adds missing responses text configuration for Koog 1 1 1`() {
        val normalized = Json.parseToJsonElement(
            normalizeResponsesApiPayload("""{"id":"response-id","output":[]}"""),
        ).jsonObject

        assertTrue(normalized["text"]!!.jsonObject.isEmpty())
    }

    @Test
    fun `normalizes compatible token usage for Koog responses parser`() {
        val normalized = Json.parseToJsonElement(
            normalizeResponsesApiPayload(
                """{"usage":{"prompt_tokens":12,"completion_tokens":5,"total_tokens":17}}""",
            ),
        ).jsonObject["usage"]!!.jsonObject

        assertEquals("12", normalized["input_tokens"]!!.jsonPrimitive.content)
        assertEquals("5", normalized["output_tokens"]!!.jsonPrimitive.content)
        assertEquals("0", normalized["input_tokens_details"]!!.jsonObject["cached_tokens"]!!.jsonPrimitive.content)
        assertEquals("0", normalized["output_tokens_details"]!!.jsonObject["reasoning_tokens"]!!.jsonPrimitive.content)
    }

    @Test
    fun `normalizes null output text annotations for Koog responses parser`() {
        val normalized = Json.parseToJsonElement(
            normalizeResponsesApiPayload(
                """{"output":[{"type":"message","content":[{"type":"output_text","annotations":null,"text":"ok"}]}]}""",
            ),
        ).jsonObject
        val annotations = normalized["output"]!!.jsonArray[0].jsonObject["content"]!!
            .jsonArray[0].jsonObject["annotations"]!!.jsonArray

        assertTrue(annotations.isEmpty())
    }

    @Test
    fun `normalizes blank compatible response status as completed`() {
        val normalized = Json.parseToJsonElement(
            normalizeResponsesApiPayload(
                """{"status":"","output":[{"type":"message","status":"","content":[]}]}""",
            ),
        ).jsonObject

        assertEquals("completed", normalized["status"]!!.jsonPrimitive.content)
        assertEquals(
            "completed",
            normalized["output"]!!.jsonArray[0].jsonObject["status"]!!.jsonPrimitive.content,
        )
    }

    @Test
    fun `normalizes xhigh response metadata for Koog 1 1 1`() {
        val normalized = Json.parseToJsonElement(
            normalizeResponsesApiPayload("""{"reasoning":{"effort":"xhigh"},"output":[]}"""),
        ).jsonObject

        assertEquals("high", normalized["reasoning"]!!.jsonObject["effort"]!!.jsonPrimitive.content)
    }
}
