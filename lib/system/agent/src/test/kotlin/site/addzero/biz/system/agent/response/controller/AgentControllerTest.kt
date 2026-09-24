package site.addzero.biz.system.agent.response.controller

import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.context.AgentContextSnapshot
import site.addzero.biz.system.agent.context.AgentContextSnapshotCreateRequest
import site.addzero.biz.system.agent.context.generated.service.AgentContextSnapshotService
import site.addzero.biz.system.agent.context.AgentResolvedContextSnapshot
import site.addzero.biz.system.agent.conversation.AgentActor
import site.addzero.biz.system.agent.conversation.AgentExecutionRequest
import site.addzero.biz.system.agent.conversation.generated.service.AgentConversationService
import site.addzero.biz.system.agent.conversation.AgentConversationCreateCommand
import site.addzero.biz.system.agent.conversation.AgentConversationModelCommand
import site.addzero.biz.system.agent.conversation.AgentConversationSummary
import site.addzero.biz.system.agent.conversation.AgentMessageRole
import site.addzero.biz.system.agent.conversation.AgentProviderSettingsCommand
import site.addzero.biz.system.agent.conversation.AgentProviderSettingsView
import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.conversation.AgentMessagePart
import site.addzero.biz.system.agent.definition.structured.ConfiguredStructuredOutputService
import site.addzero.biz.system.agent.formfill.PageFormFillResponse
import site.addzero.biz.system.agent.formfill.PageFormFillService
import site.addzero.biz.system.agent.definition.AgentDefinitionSettingsCommand
import site.addzero.biz.system.agent.definition.AgentDefinitionSettingsService
import site.addzero.biz.system.agent.definition.AgentDefinitionSettingsView
import site.addzero.biz.system.agent.definition.structured.AgentStructuredOutput
import site.addzero.biz.system.agent.response.execution.AgentExecutionErrorCode
import site.addzero.biz.system.agent.response.execution.AgentExecutionException
import site.addzero.biz.system.agent.response.execution.AgentReasoningEffort
import site.addzero.biz.system.agent.response.execution.AgentRunEvent
import site.addzero.biz.system.agent.response.execution.AgentRunPhase
import site.addzero.biz.system.agent.response.execution.AgentRunState
import site.addzero.biz.system.agent.provider.AgentProviderModel
import site.addzero.biz.system.agent.response.AgentConversation
import site.addzero.biz.system.agent.response.AgentConversationCreateRequest
import site.addzero.biz.system.agent.response.AgentResponse
import site.addzero.biz.system.agent.response.AgentResponseCreateRequest
import site.addzero.biz.system.agent.response.AgentResponseEventSink
import site.addzero.biz.system.agent.response.AgentResponseLifecycleEvent
import site.addzero.biz.system.agent.response.AgentResponseMessage
import site.addzero.biz.system.agent.response.AgentResponseOutputContent
import site.addzero.biz.system.agent.response.AgentResponseOutputTextDeltaEvent
import site.addzero.biz.system.agent.response.AgentResponseProtocol
import site.addzero.biz.system.agent.response.AgentResponseRunEvent
import site.addzero.biz.system.agent.response.AgentResponseStatus
import site.addzero.biz.system.agent.response.generated.service.AgentResponsesService
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.time.LocalDateTime

class AgentControllerTest {
    @Test
    fun `reads and updates structured output settings on the management path`() = testApplication {
        val definitions = RecordingAgentDefinitionSettingsService()
        application {
            configurePlatformWeb()
            routing {
                installAgentController(
                    service = RecordingAgentConversationService(),
                    definitionSettingsService = definitions,
                    authenticationRequired = false,
                )
            }
        }

        val read = client.get("/agent/definitions/constantItemCompletion")
        val updated = client.put("/agent/definitions/constantItemCompletion") {
            jsonBody(
                """
                {
                  "modelCode": "model-next",
                  "instructions": "补全当前常量",
                  "structuredOutput": {
                    "name": "constant_item_completion",
                    "schema": {"type": "object"},
                    "strict": true
                  }
                }
                """.trimIndent(),
            )
        }
        val readJson = jacksonObjectMapper().readTree(read.body<String>())
        val updatedJson = jacksonObjectMapper().readTree(updated.body<String>())

        assertEquals(HttpStatusCode.OK, read.status)
        assertEquals("constantItemCompletion", readJson["data"]["agentCode"].asString())
        assertEquals(HttpStatusCode.OK, updated.status)
        assertEquals("model-next", updatedJson["data"]["modelCode"].asString())
        assertEquals("constantItemCompletion", definitions.updatedAgentCode)
    }

    @Test
    fun `generates configured structured output on the management path`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installAgentController(
                    service = RecordingAgentConversationService(),
                    structuredOutputService = ConfiguredStructuredOutputService {
                        mapOf(
                            "name" to "ENABLED",
                            "type" to "INT",
                            "value" to "1",
                            "description" to "开启状态。",
                        )
                    },
                    authenticationRequired = false,
                )
            }
        }

        val response = client.post("/agent/structured-output") {
            jsonBody(
                """{"agentCode":"constantItemCompletion","input":{"description":"开","value":"1"}}""",
            )
        }
        val json = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(0, json["code"].asInt())
        assertEquals("ENABLED", json["data"]["name"].asString())
        assertEquals("INT", json["data"]["type"].asString())
    }

    @Test
    fun `fills page forms through the management path`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installAgentController(
                    service = RecordingAgentConversationService(),
                    pageFormFillService = PageFormFillService { request ->
                        PageFormFillResponse(
                            values = mapOf("deviceName" to "三号釜"),
                            filledFields = listOf("deviceName"),
                            warnings = emptyList(),
                            provider = "openai",
                            model = "gpt-test",
                        ).also { assertEquals("IOT_DEVICE_FORM", request.formKey) }
                    },
                    authenticationRequired = false,
                )
            }
        }

        val response = client.post("/agent/form-fill") {
            jsonBody(
                """
                {
                  "formKey": "IOT_DEVICE_FORM",
                  "formName": "IoT 设备表单",
                  "userInput": "设备叫三号釜",
                  "fields": [
                    {"field": "deviceName", "label": "设备名称", "type": "string"}
                  ]
                }
                """.trimIndent(),
            )
        }
        val json = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(0, json["code"].asInt())
        assertEquals("三号釜", json["data"]["values"]["deviceName"].asString())
        assertEquals("deviceName", json["data"]["filledFields"][0].asString())
        assertEquals("gpt-test", json["data"]["model"].asString())
    }

    @Test
    fun `serves raw responses objects without the platform result envelope`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installAgentController(
                    service = RecordingAgentConversationService(),
                    responsesService = RecordingAgentResponsesService(),
                    contextSnapshotService = RecordingContextSnapshotService(),
                    authenticationRequired = false,
                )
            }
        }

        val response = client.post("/v1/responses") {
            jsonBody(
                """
                {
                  "model": "gpt-5-mini",
                  "input": "hello",
                  "metadata": {"agent_context_snapshot_id": "ctx_test"}
                }
                """.trimIndent(),
            )
        }
        val json = jacksonObjectMapper().readTree(response.body<String>())
        val retrieved = client.get("/v1/responses/resp_test")
        val cancelled = client.post("/v1/responses/resp_test/cancel")
        val retrievedJson = jacksonObjectMapper().readTree(retrieved.body<String>())
        val cancelledJson = jacksonObjectMapper().readTree(cancelled.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals("resp_test", json["id"].asString())
        assertEquals("response", json["object"].asString())
        assertTrue(json["created_at"].isNumber)
        assertFalse(json.has("data"))
        assertEquals("resp_test", retrievedJson["id"].asString())
        assertEquals("completed", retrievedJson["status"].asString())
        assertEquals("cancelled", cancelledJson["status"].asString())
    }

    @Test
    fun `streams standard response events and done sentinel`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installAgentController(
                    service = RecordingAgentConversationService(),
                    responsesService = RecordingAgentResponsesService(),
                    contextSnapshotService = RecordingContextSnapshotService(),
                    authenticationRequired = false,
                )
            }
        }

        val response = client.post("/v1/responses") {
            jsonBody("""{"model":"gpt-5-mini","input":"hello","stream":true}""")
        }
        val stream = response.body<String>()

        assertEquals(HttpStatusCode.OK, response.status)
        assertTrue(stream.contains("event: response.created"))
        assertTrue(stream.contains("event: response.output_text.delta"))
        assertTrue(stream.contains("event: response.completed"))
        assertTrue(stream.contains("\"sequence_number\":0"))
        assertTrue(stream.contains("\"sequence_number\":1"))
        assertTrue(stream.contains("\"sequence_number\":2"))
        assertTrue(stream.endsWith("data: [DONE]\n\n"))
    }

    @Test
    fun `streams explicitly requested agent run extensions alongside standard events`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installAgentController(
                    service = RecordingAgentConversationService(),
                    responsesService = RecordingAgentResponsesService(),
                    authenticationRequired = false,
                )
            }
        }

        val response = client.post("/v1/responses") {
            jsonBody(
                """{"model":"gpt-5-mini","input":"hello","stream":true,"metadata":{"agent_trace":"true"}}""",
            )
        }
        val stream = response.body<String>()

        assertEquals(HttpStatusCode.OK, response.status)
        assertTrue(stream.contains("event: agent.run"))
        assertTrue(stream.contains("\"event_id\":\"run_test_0\""))
        assertTrue(stream.contains("event: response.completed"))
    }

    @Test
    fun `returns openai error shape for unsupported response fields`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installAgentController(
                    service = RecordingAgentConversationService(),
                    responsesService = RecordingAgentResponsesService(),
                    authenticationRequired = false,
                )
            }
        }

        val response = client.post("/v1/responses") {
            jsonBody("""{"model":"gpt-5-mini","input":"hello","temperature":0.2}""")
        }
        val json = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.BadRequest, response.status)
        assertEquals("invalid_request_error", json["error"]["type"].asString())
        assertEquals("temperature", json["error"]["param"].asString())
        assertEquals("unsupported_parameter", json["error"]["code"].asString())
        assertFalse(json.has("data"))
    }

    @Test
    fun `creates conversations and context snapshots on their protocol paths`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installAgentController(
                    service = RecordingAgentConversationService(),
                    responsesService = RecordingAgentResponsesService(),
                    contextSnapshotService = RecordingContextSnapshotService(),
                    authenticationRequired = false,
                )
            }
        }

        val conversation = client.post("/v1/conversations") {
            jsonBody("""{"metadata":{"scope":"test"}}""")
        }
        val snapshot = client.post("/agent/context-snapshots") {
            jsonBody(
                """
                {
                  "scene": "entity-model",
                  "resource_refs": [{"type": "entity", "id": "alarm"}],
                  "draft": {"name": "Alarm"}
                }
                """.trimIndent(),
            )
        }
        val conversationJson = jacksonObjectMapper().readTree(conversation.body<String>())
        val snapshotJson = jacksonObjectMapper().readTree(snapshot.body<String>())

        assertEquals(HttpStatusCode.OK, conversation.status)
        assertEquals("conv_test", conversationJson["id"].asString())
        assertEquals("conversation", conversationJson["object"].asString())
        assertEquals(HttpStatusCode.OK, snapshot.status)
        assertEquals("ctx_test", snapshotJson["id"].asString())
        assertTrue(snapshotJson["expires_at"].isNumber)
    }

    @Test
    fun `keeps management endpoints and removes legacy chat routes`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                installAgentController(RecordingAgentConversationService(), authenticationRequired = false)
            }
        }

        val settings = client.get("/agent/settings")
        val models = client.get("/agent/models")
        val conversations = client.get("/agent/conversations")
        val messages = client.get("/agent/messages?id=21")
        val chat = client.post("/agent/chat") { jsonBody("{}") }
        val cancel = client.post("/agent/chat/cancel") { jsonBody("{}") }
        val chatJson = jacksonObjectMapper().readTree(chat.body<String>())
        val cancelJson = jacksonObjectMapper().readTree(cancel.body<String>())

        assertEquals(HttpStatusCode.OK, settings.status)
        assertEquals(HttpStatusCode.OK, models.status)
        assertEquals(HttpStatusCode.OK, conversations.status)
        assertEquals(HttpStatusCode.OK, messages.status)
        assertEquals(HttpStatusCode.NotFound, chat.status)
        assertEquals(HttpStatusCode.NotFound, cancel.status)
        assertEquals(HttpStatusCode.NotFound.value, chatJson["code"].asInt())
        assertEquals(HttpStatusCode.NotFound.value, cancelJson["code"].asInt())
    }
}

private fun io.ktor.client.request.HttpRequestBuilder.jsonBody(value: String) {
    header(HttpHeaders.ContentType, ContentType.Application.Json.toString())
    setBody(value)
}

private class RecordingAgentConversationService : AgentConversationService {
    var actor: AgentActor? = null

    override suspend fun settings(): AgentProviderSettingsView = AgentProviderSettingsView(
        baseUrl = "https://api.openai.com",
        apiKeyConfigured = true,
        apiKeyMasked = "••••test",
    )

    override suspend fun updateSettings(
        command: AgentProviderSettingsCommand,
        actor: AgentActor,
    ): AgentProviderSettingsView = settings().also { this.actor = actor }

    override suspend fun models(): List<AgentProviderModel> = listOf(AgentProviderModel("gpt-5-mini"))

    override suspend fun conversations(actor: AgentActor): List<AgentConversationSummary> = listOf(
        AgentConversationSummary(
            id = 21,
            externalId = "conv_test",
            title = "订单元数据",
            modelId = "gpt-5-mini",
            createTime = LocalDateTime.of(2026, 8, 8, 9, 0),
            updateTime = LocalDateTime.of(2026, 8, 8, 9, 5),
        ),
    )

    override suspend fun createConversation(
        command: AgentConversationCreateCommand,
        actor: AgentActor,
    ): Long = 21L.also { this.actor = actor }

    override suspend fun updateConversationModel(
        command: AgentConversationModelCommand,
        actor: AgentActor,
    ): Boolean = true.also { this.actor = actor }

    override suspend fun deleteConversations(ids: List<Long>, actor: AgentActor): Boolean = true

    override suspend fun messages(conversationId: Long, actor: AgentActor): List<AgentMessage> = emptyList()
}

private class RecordingAgentDefinitionSettingsService : AgentDefinitionSettingsService {
    var updatedAgentCode: String? = null

    override suspend fun settings(agentCode: String): AgentDefinitionSettingsView = view(agentCode, "model-test")

    override suspend fun update(
        agentCode: String,
        command: AgentDefinitionSettingsCommand,
    ): AgentDefinitionSettingsView {
        updatedAgentCode = agentCode
        return view(agentCode, command.modelCode)
    }

    private fun view(agentCode: String, modelCode: String) = AgentDefinitionSettingsView(
        agentCode = agentCode,
        name = "常量项补全",
        modelCode = modelCode,
        instructions = "补全当前常量",
        structuredOutput = AgentStructuredOutput(
            name = "constant_item_completion",
            schema = mapOf("type" to "object"),
        ),
    )
}

private class RecordingAgentResponsesService : AgentResponsesService {
    override suspend fun create(
        request: AgentResponseCreateRequest,
        actor: AgentActor,
        events: AgentResponseEventSink?,
    ): AgentResponse {
        val initial = response(request, AgentResponseStatus.in_progress)
        val completed = response(request, AgentResponseStatus.completed)
        events?.emit(AgentResponseLifecycleEvent("response.created", initial, 0))
        if (request.metadata["agent_trace"] == "true") {
            events?.emit(
                AgentResponseRunEvent(
                    responseId = "resp_test",
                    eventId = "run_test_0",
                    phase = "model",
                    state = "running",
                    label = "正在请求模型",
                    sequenceNumber = 1,
                ),
            )
        }
        val outputSequence = if (request.metadata["agent_trace"] == "true") 2 else 1
        events?.emit(
            AgentResponseOutputTextDeltaEvent(
                itemId = "msg_test",
                outputIndex = 0,
                contentIndex = 0,
                delta = "ok",
                sequenceNumber = outputSequence,
            ),
        )
        events?.emit(AgentResponseLifecycleEvent("response.completed", completed, outputSequence + 1))
        return completed
    }

    override suspend fun retrieve(responseId: String, actor: AgentActor): AgentResponse =
        response(minimalRequest(), AgentResponseStatus.completed)

    override suspend fun cancel(responseId: String, actor: AgentActor): AgentResponse =
        response(minimalRequest(), AgentResponseStatus.cancelled)

    override suspend fun createConversation(
        request: AgentConversationCreateRequest,
        actor: AgentActor,
    ): AgentConversation = AgentConversation(
        id = "conv_test",
        createdAt = 1_755_600_000,
        metadata = request.metadata,
    )

    private fun response(request: AgentResponseCreateRequest, status: AgentResponseStatus): AgentResponse = AgentResponse(
        id = "resp_test",
        createdAt = 1_755_600_000,
        status = status,
        model = request.model,
        output = if (status == AgentResponseStatus.completed) {
            listOf(
                AgentResponseMessage(
                    id = "msg_test",
                    content = listOf(AgentResponseOutputContent(text = "ok")),
                ),
            )
        } else {
            emptyList()
        },
        toolChoice = request.toolChoice,
        completedAt = if (status == AgentResponseStatus.completed) 1_755_600_001 else null,
        outputText = if (status == AgentResponseStatus.completed) "ok" else "",
    )

    private fun minimalRequest(): AgentResponseCreateRequest = AgentResponseProtocol.parseCreateRequest(
        jacksonObjectMapper().readTree("""{"model":"gpt-5-mini","input":"hello"}"""),
    )
}

private class RecordingContextSnapshotService : AgentContextSnapshotService {
    override suspend fun create(
        request: AgentContextSnapshotCreateRequest,
        actor: AgentActor,
    ): AgentContextSnapshot = AgentContextSnapshot(
        id = "ctx_test",
        expiresAt = 1_755_600_900,
    )

    override suspend fun resolve(
        snapshotId: String,
        actor: AgentActor,
    ): AgentResolvedContextSnapshot = AgentResolvedContextSnapshot(
        id = snapshotId,
        scene = "entity-model",
        resourceRefs = emptyList(),
        draft = null,
        state = null,
    )
}
