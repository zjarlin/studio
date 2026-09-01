package site.addzero.biz.system.agent.tool

import ai.koog.agents.core.tools.SimpleTool
import ai.koog.agents.core.tools.ToolDescriptor
import ai.koog.agents.core.tools.ToolRegistry
import ai.koog.prompt.Prompt
import ai.koog.prompt.llm.LLModel
import ai.koog.prompt.message.Message
import ai.koog.prompt.message.MessagePart
import ai.koog.prompt.message.ResponseMetaInfo
import ai.koog.serialization.typeToken
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.Serializable
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.conversation.AgentActor
import site.addzero.biz.system.agent.conversation.AgentMessageRole
import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.conversation.AgentMessagePart
import site.addzero.biz.system.agent.response.execution.AgentContextUsage
import site.addzero.biz.system.agent.response.execution.AgentExecutionErrorCode
import site.addzero.biz.system.agent.response.execution.AgentExecutionException
import site.addzero.biz.system.agent.response.execution.AgentRunEvent
import site.addzero.biz.system.agent.response.execution.AgentRunPhase
import site.addzero.biz.system.agent.response.execution.AgentRunState
import site.addzero.biz.system.agent.response.execution.ModelRunResult
import site.addzero.biz.system.agent.tool.service.impl.ToolConversationAgentImpl
import site.addzero.biz.system.agent.response.execution.PromptRunner
import site.addzero.biz.system.agent.definition.prompt.PreparedPromptHistory
import site.addzero.biz.system.agent.provider.AgentProviderConnection
import site.addzero.biz.system.agent.response.AgentResponseFunctionTool
import site.addzero.biz.system.agent.tool.generated.dto.AgentToolSet
import tools.jackson.databind.json.JsonMapper

class ToolConversationAgentTest {
    @Test
    fun `executes auto local tool and returns its result to the model`() = runBlocking {
        val counter = ExecutionCounter()
        val events = mutableListOf<AgentRunEvent>()
        val runner = ScriptedPromptRunner(
            assistant(MessagePart.Tool.Call(id = "provider_call", tool = TOOL_NAME, args = "{\"value\":\"hello\"}")),
            assistant(MessagePart.Text("done")),
        )
        val agent = ToolConversationAgentImpl(
            modelRunner = runner,
            registryAssembler = ToolRegistryAssembler(
                listOf(TestContributor(counter, AgentToolConfirmation.AUTO)),
            ),
        )

        val result = agent.respond(request(), events::add)

        assertEquals(1, counter.count)
        assertEquals(2, runner.prompts.size)
        val toolResult = runner.prompts.last().messages
            .filterIsInstance<Message.User>()
            .last()
            .parts
            .filterIsInstance<MessagePart.Tool.Result>()
            .single()
        assertEquals("HELLO", toolResult.output)
        assertEquals(
            listOf(AgentFunctionCallHandling.SERVER_EXECUTED),
            result.output.filterIsInstance<AgentToolConversationOutput.FunctionCall>().map { it.handling },
        )
        assertEquals("done", result.output.filterIsInstance<AgentToolConversationOutput.Text>().single().value)
        assertEquals(
            listOf(AgentRunState.RUNNING, AgentRunState.COMPLETED),
            events.filter { event -> event.phase == AgentRunPhase.TOOL }.map(AgentRunEvent::state),
        )
        assertEquals(
            setOf("provider_call"),
            events.filter { event -> event.phase == AgentRunPhase.TOOL }.mapNotNull(AgentRunEvent::key).toSet(),
        )
    }

    @Test
    fun `returns confirmation call without executing required local tool`() = runBlocking {
        val counter = ExecutionCounter()
        val runner = ScriptedPromptRunner(
            assistant(MessagePart.Tool.Call(id = "provider_call", tool = TOOL_NAME, args = "{\"value\":\"hello\"}")),
        )
        val agent = ToolConversationAgentImpl(
            modelRunner = runner,
            registryAssembler = ToolRegistryAssembler(
                listOf(TestContributor(counter, AgentToolConfirmation.REQUIRED)),
            ),
        )

        val result = agent.respond(request(), ::ignoreEvent)

        assertEquals(0, counter.count)
        assertEquals(1, runner.prompts.size)
        assertEquals(
            AgentFunctionCallHandling.CONFIRMATION_REQUIRED,
            result.output.filterIsInstance<AgentToolConversationOutput.FunctionCall>().single().handling,
        )
    }

    @Test
    fun `returns unregistered declared function for client execution`() = runBlocking {
        val runner = ScriptedPromptRunner(
            assistant(MessagePart.Tool.Call(id = "provider_call", tool = TOOL_NAME, args = "{\"value\":\"hello\"}")),
        )
        val agent = ToolConversationAgentImpl(
            modelRunner = runner,
            registryAssembler = ToolRegistryAssembler(emptyList()),
        )

        val result = agent.respond(request(), ::ignoreEvent)

        assertEquals(TOOL_NAME, runner.descriptors.single().single().name)
        assertEquals(
            AgentFunctionCallHandling.CLIENT_REQUIRED,
            result.output.filterIsInstance<AgentToolConversationOutput.FunctionCall>().single().handling,
        )
    }

    @Test
    fun `stops before executing calls beyond max tool calls`() = runBlocking {
        val counter = ExecutionCounter()
        val runner = ScriptedPromptRunner(
            assistant(
                MessagePart.Tool.Call(id = "one", tool = TOOL_NAME, args = "{\"value\":\"one\"}"),
                MessagePart.Tool.Call(id = "two", tool = TOOL_NAME, args = "{\"value\":\"two\"}"),
            ),
        )
        val agent = ToolConversationAgentImpl(
            modelRunner = runner,
            registryAssembler = ToolRegistryAssembler(
                listOf(TestContributor(counter, AgentToolConfirmation.AUTO)),
            ),
        )

        val result = agent.respond(request(maxToolCalls = 1), ::ignoreEvent)

        assertEquals(0, counter.count)
        assertEquals("max_tool_calls", result.incompleteReason)
        assertTrue(result.output.isEmpty())
    }

    @Test
    fun `executes an approved continuation before requesting the model`() = runBlocking {
        val counter = ExecutionCounter()
        val runner = ScriptedPromptRunner(assistant(MessagePart.Text("confirmed")))
        val agent = ToolConversationAgentImpl(
            modelRunner = runner,
            registryAssembler = ToolRegistryAssembler(
                listOf(TestContributor(counter, AgentToolConfirmation.REQUIRED)),
            ),
        )

        val result = agent.respond(
            request(
                continuations = listOf(
                    AgentToolContinuation(
                        callId = "call_public",
                        providerCallId = "provider_call",
                        name = TOOL_NAME,
                        arguments = "{\"value\":\"hello\"}",
                        output = null,
                        executeLocally = true,
                    ),
                ),
            ),
            ::ignoreEvent,
        )

        assertEquals(1, counter.count)
        assertEquals(setOf("call_public"), result.resolvedCallIds)
        val toolResult = runner.prompts.single().messages
            .filterIsInstance<Message.User>()
            .last()
            .parts
            .filterIsInstance<MessagePart.Tool.Result>()
            .single()
        assertEquals("provider_call", toolResult.id)
        assertEquals("HELLO", toolResult.output)
    }

    @Test
    fun `applies and validates Responses json schema text format`() = runBlocking {
        val format = mapper.readTree(
            """
            {
              "type": "json_schema",
              "name": "answer",
              "strict": true,
              "schema": {
                "type": "object",
                "properties": {"answer": {"type": "string"}},
                "required": ["answer"],
                "additionalProperties": false
              }
            }
            """.trimIndent(),
        )
        val runner = ScriptedPromptRunner(assistant(MessagePart.Text("{\"answer\":\"ok\"}")))
        val agent = ToolConversationAgentImpl(runner, ToolRegistryAssembler(emptyList()))

        val result = agent.respond(request(textFormat = format), ::ignoreEvent)

        assertEquals("{\"answer\":\"ok\"}", result.output.filterIsInstance<AgentToolConversationOutput.Text>().single().value)
        assertTrue(runner.prompts.single().params.schema != null)
    }

    @Test
    fun `rejects model text that violates Responses json schema`() {
        val format = mapper.readTree(
            """{"type":"json_schema","name":"answer","schema":{"type":"object","required":["answer"]}}""",
        )
        val runner = ScriptedPromptRunner(assistant(MessagePart.Text("{}")))
        val agent = ToolConversationAgentImpl(runner, ToolRegistryAssembler(emptyList()))

        val error = assertThrows(AgentExecutionException::class.java) {
            runBlocking { agent.respond(request(textFormat = format), ::ignoreEvent) }
        }

        assertEquals(AgentExecutionErrorCode.INVALID_STRUCTURED_OUTPUT, error.code)
    }

    private fun request(
        maxToolCalls: Int? = null,
        continuations: List<AgentToolContinuation> = emptyList(),
        textFormat: tools.jackson.databind.JsonNode? = null,
    ): AgentToolConversationRequest = AgentToolConversationRequest(
        connection = AgentProviderConnection(apiKey = "test", baseUrl = "http://localhost/v1"),
        messages = listOf(
            AgentMessage(
                id = "msg_user",
                role = AgentMessageRole.user,
                parts = listOf(AgentMessagePart(type = "text", text = "run tool")),
            ),
        ),
        input = "run tool",
        modelId = "gpt-5-mini",
        instructions = null,
        reasoningEffort = null,
        textFormat = textFormat,
        executionContext = AgentExecutionContext(
            actor = AgentActor(userId = 1, permissions = setOf("example:execute")),
            pageContext = null,
            responseId = "resp_test",
            conversationId = null,
        ),
        tools = listOf(
            AgentResponseFunctionTool(
                name = TOOL_NAME,
                description = "Uppercase text",
                parameters = mapper.readTree(
                    """{"type":"object","properties":{"value":{"type":"string"}},"required":["value"],"additionalProperties":false}""",
                ),
                strict = true,
            ),
        ),
        toolChoice = mapper.readTree("\"auto\""),
        parallelToolCalls = true,
        maxToolCalls = maxToolCalls,
        continuations = continuations,
    )
}

private class TestContributor(
    private val counter: ExecutionCounter,
    private val confirmation: AgentToolConfirmation,
) : ToolRegistryContributor {
    override fun contribute(context: AgentExecutionContext): AgentToolSet = AgentToolSet(
        registry = ToolRegistry { tool(UppercaseTool(counter)) },
        policies = mapOf(
            TOOL_NAME to AgentToolPolicy(
                requiredPermissions = setOf("example:execute"),
                confirmation = confirmation,
            ),
        ),
    )
}

private class ExecutionCounter {
    var count: Int = 0
}

@Serializable
private data class UppercaseArgs(val value: String)

private class UppercaseTool(
    private val counter: ExecutionCounter,
) : SimpleTool<UppercaseArgs>(
    argsType = typeToken<UppercaseArgs>(),
    name = TOOL_NAME,
    description = "Uppercase text",
) {
    override suspend fun execute(args: UppercaseArgs): String {
        counter.count += 1
        return args.value.uppercase()
    }
}

private class ScriptedPromptRunner(
    vararg responses: Message.Assistant,
) : PromptRunner {
    private val responses = ArrayDeque(responses.toList())
    val prompts = mutableListOf<Prompt>()
    val descriptors = mutableListOf<List<ToolDescriptor>>()

    override suspend fun executePrompt(
        connection: AgentProviderConnection,
        prompt: Prompt,
        model: LLModel,
        history: PreparedPromptHistory,
        observer: suspend (AgentRunEvent) -> Unit,
        tools: List<ToolDescriptor>,
    ): ModelRunResult {
        prompts += prompt
        descriptors += tools
        val response = responses.removeFirst()
        return ModelRunResult(
            text = response.textContent(),
            contextUsage = AgentContextUsage(
                inputTokens = 10,
                outputTokens = 2,
                totalTokens = 12,
                contextWindow = 128_000,
                contextWindowEstimated = false,
            ),
            message = response,
        )
    }
}

private fun assistant(vararg parts: MessagePart.ResponsePart): Message.Assistant = Message.Assistant(
    parts = parts.toList(),
    metaInfo = ResponseMetaInfo.Empty,
)

private suspend fun ignoreEvent(event: AgentRunEvent) = Unit

private val mapper = JsonMapper.builder().build()
private const val TOOL_NAME = "example_uppercase"
