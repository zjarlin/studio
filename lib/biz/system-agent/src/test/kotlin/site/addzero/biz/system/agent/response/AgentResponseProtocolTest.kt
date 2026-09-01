package site.addzero.biz.system.agent.response

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import tools.jackson.databind.json.JsonMapper
import tools.jackson.module.kotlin.kotlinModule

class AgentResponseProtocolTest {
    private val mapper = JsonMapper.builder().addModule(kotlinModule()).build()

    @Test
    fun `parses supported response fields and structured user input`() {
        val request = AgentResponseProtocol.parseCreateRequest(
            mapper.readTree(
                """
                {
                  "model": "gpt-5-mini",
                  "input": [{
                    "type": "message",
                    "role": "user",
                    "content": [{"type": "input_text", "text": "补全字段说明"}]
                  }],
                  "instructions": "保持字段语义一致",
                  "metadata": {"agent_context_snapshot_id": "ctx_01JTEST"},
                  "reasoning": {"effort": "high"},
                  "text": {"format": {"type": "text"}},
                  "tools": [{
                    "type": "function",
                    "name": "query_dictionary",
                    "description": "查询字典",
                    "parameters": {
                      "type": "object",
                      "properties": {},
                      "additionalProperties": false
                    },
                    "strict": true
                  }],
                  "tool_choice": "auto",
                  "parallel_tool_calls": false,
                  "max_tool_calls": 3,
                  "store": false
                }
                """.trimIndent(),
            ),
        )

        assertEquals("gpt-5-mini", request.model)
        assertEquals("补全字段说明", AgentResponseProtocol.extractUserText(request.input))
        assertEquals("ctx_01JTEST", request.metadata["agent_context_snapshot_id"])
        assertEquals("high", request.reasoning?.effort)
        assertEquals("query_dictionary", request.tools.single().name)
        assertFalse(request.parallelToolCalls)
        assertEquals(3, request.maxToolCalls)
        assertFalse(request.store)
    }

    @Test
    fun `rejects reasoning summary instead of silently ignoring it`() {
        val error = assertThrows(AgentResponseProtocolException::class.java) {
            AgentResponseProtocol.parseCreateRequest(
                mapper.readTree(
                    """{"model":"gpt-5-mini","input":"hello","reasoning":{"summary":"auto"}}""",
                ),
            )
        }

        assertEquals("reasoning.summary", error.param)
        assertEquals("unsupported_parameter", error.errorCode)
    }

    @Test
    fun `rejects unsupported fields instead of ignoring them`() {
        val error = assertThrows(AgentResponseProtocolException::class.java) {
            AgentResponseProtocol.parseCreateRequest(
                mapper.readTree(
                    """
                    {
                      "model": "gpt-5-mini",
                      "input": "hello",
                      "temperature": 0.2
                    }
                    """.trimIndent(),
                ),
            )
        }

        assertEquals("temperature", error.param)
        assertEquals("unsupported_parameter", error.errorCode)
        assertEquals("invalid_request_error", error.toError().error.type)
    }

    @Test
    fun `rejects conversation and previous response id together`() {
        val error = assertThrows(AgentResponseProtocolException::class.java) {
            AgentResponseProtocol.parseCreateRequest(
                mapper.readTree(
                    """
                    {
                      "model": "gpt-5-mini",
                      "input": "continue",
                      "conversation": "conv_01JTEST",
                      "previous_response_id": "resp_01JTEST"
                    }
                    """.trimIndent(),
                ),
            )
        }

        assertEquals("previous_response_id", error.param)
        assertEquals("mutually_exclusive_parameters", error.errorCode)
    }

    @Test
    fun `validates allowed tools choice instead of silently dropping malformed entries`() {
        val error = assertThrows(AgentResponseProtocolException::class.java) {
            AgentResponseProtocol.parseCreateRequest(
                mapper.readTree(
                    """
                    {
                      "model": "gpt-5-mini",
                      "input": "hello",
                      "tool_choice": {
                        "type": "allowed_tools",
                        "mode": "sometimes",
                        "tools": [{"type": "function", "name": "lookup"}]
                      }
                    }
                    """.trimIndent(),
                ),
            )
        }

        assertEquals("tool_choice.mode", error.param)
    }

    @Test
    fun `rejects tool choices that reference undeclared functions`() {
        val error = assertThrows(AgentResponseProtocolException::class.java) {
            AgentResponseProtocol.parseCreateRequest(
                mapper.readTree(
                    """
                    {
                      "model": "gpt-5-mini",
                      "input": "hello",
                      "tools": [],
                      "tool_choice": {"type": "function", "name": "missing"}
                    }
                    """.trimIndent(),
                ),
            )
        }

        assertEquals("tool_choice.name", error.param)
        assertEquals("invalid_tool_choice", error.errorCode)
    }

    @Test
    fun `serializes response with the standard object and snake case fields`() {
        val response = AgentResponse(
            id = "resp_01JTEST",
            createdAt = 1_755_600_000,
            status = AgentResponseStatus.completed,
            model = "gpt-5-mini",
            output = listOf(
                AgentResponseMessage(
                    id = "msg_01JTEST",
                    content = listOf(AgentResponseOutputContent(text = "done")),
                ),
            ),
            previousResponseId = "resp_01JPREVIOUS",
            toolChoice = mapper.readTree("\"auto\""),
            completedAt = 1_755_600_001,
            outputText = "done",
        )

        val json = mapper.readTree(mapper.writeValueAsString(response))

        assertEquals("response", json["object"].stringValue())
        assertEquals("resp_01JPREVIOUS", json["previous_response_id"].stringValue())
        assertEquals(1_755_600_001, json["completed_at"].longValue())
        assertEquals("done", json["output_text"].stringValue())
        assertFalse(json.has("objectType"))
        assertTrue(json["parallel_tool_calls"].booleanValue())
    }

    @Test
    fun `serializes the opted in run trace extension without changing response output`() {
        val event = AgentResponseRunEvent(
            responseId = "resp_01JTEST",
            eventId = "run_01JTEST_0",
            phase = "model",
            state = "running",
            label = "正在请求模型",
            sequenceNumber = 2,
        )

        val json = mapper.readTree(mapper.writeValueAsString(event))

        assertEquals("agent.run", json["type"].stringValue())
        assertEquals("resp_01JTEST", json["response_id"].stringValue())
        assertEquals("run_01JTEST_0", json["event_id"].stringValue())
        assertEquals("model", json["phase"].stringValue())
        assertFalse(json.has("output"))
    }

    @Test
    fun `parses immutable page context snapshot input`() {
        val request = AgentResponseProtocol.parseContextSnapshotCreateRequest(
            mapper.readTree(
                """
                {
                  "scene": "entity-model",
                  "resource_refs": [{"type": "entity", "id": "alarm"}],
                  "draft": {"name": "Alarm"},
                  "state": {"tab": "fields"}
                }
                """.trimIndent(),
            ),
        )

        assertEquals("entity-model", request.scene)
        assertEquals("alarm", request.resourceRefs.single().id)
        assertEquals("Alarm", request.draft?.get("name")?.stringValue())
        assertEquals("fields", request.state?.get("tab")?.stringValue())
    }
}
