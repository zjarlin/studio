package site.addzero.biz.system.agent.response

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import site.addzero.biz.system.agent.context.AgentResolvedContextSnapshot
import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.conversation.AgentMessagePart
import site.addzero.biz.system.agent.conversation.AgentMessageRole
import tools.jackson.module.kotlin.jacksonObjectMapper

class AgentResponseDataEventTest {
    @Test
    fun `streams typed plugin data without ui message protocol`() = runBlocking {
        val events = mutableListOf<AgentResponseStreamEvent>()
        val emitter = AgentResponseEventEmitter(events::add)

        emitter.emitData(
            "resp_test",
            AgentMessage(
                id = "msg_test",
                role = AgentMessageRole.assistant,
                parts = listOf(
                    AgentMessagePart("data-context", data = mapOf("totalTokens" to 1)),
                    AgentMessagePart("data-metadata", "metadata", data = mapOf("summary" to "ok")),
                ),
            ),
        )

        val event = events.single() as AgentResponseDataEvent
        assertEquals("agent.data", event.type)
        assertEquals("data-metadata", event.dataType)
        assertEquals("ok", event.data["summary"])
    }

    @Test
    fun `flattens context snapshot state for plugin selection`() {
        val mapper = jacksonObjectMapper()
        val context = AgentResolvedContextSnapshot(
            id = "ctx_test",
            scene = "metadata.model",
            resourceRefs = emptyList(),
            draft = mapper.readTree("{\"modelCode\":\"order\"}"),
            state = mapper.readTree("{\"scope\":\"model\",\"currentModel\":{\"modelCode\":\"order\"}}"),
        ).toAgentContext()

        assertEquals("model", context["scope"])
        assertEquals("order", (context["currentModel"] as tools.jackson.databind.JsonNode)["modelCode"].stringValue())
        assertNull(context["state"])
    }
}
