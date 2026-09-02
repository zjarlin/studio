package site.addzero.biz.system.agent.response.execution

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Test

class AgentRunTraceTest {
    @Test
    fun `updates one trace item across a phase lifecycle`() = runBlocking {
        val emitted = mutableListOf<AgentRunTraceItem>()
        val trace = AgentRunTrace("resp_test", emitted::add)

        trace.record(AgentRunEvent(AgentRunPhase.MODEL, AgentRunState.RUNNING, "正在请求模型"))
        trace.record(AgentRunEvent(AgentRunPhase.MODEL, AgentRunState.COMPLETED, "模型响应完成"))

        assertEquals(emitted.first().id, emitted.last().id)
        assertEquals(AgentRunState.COMPLETED, trace.snapshot().single().state)
    }

    @Test
    fun `keeps parallel tool calls as separate trace items`() = runBlocking {
        val trace = AgentRunTrace("resp_test")

        trace.record(AgentRunEvent(AgentRunPhase.TOOL, AgentRunState.RUNNING, "正在执行工具 one", "call_one"))
        trace.record(AgentRunEvent(AgentRunPhase.TOOL, AgentRunState.RUNNING, "正在执行工具 two", "call_two"))
        trace.record(AgentRunEvent(AgentRunPhase.TOOL, AgentRunState.COMPLETED, "已执行工具 one", "call_one"))
        trace.record(AgentRunEvent(AgentRunPhase.TOOL, AgentRunState.COMPLETED, "已执行工具 two", "call_two"))

        val items = trace.snapshot()
        assertEquals(2, items.size)
        assertNotEquals(items[0].id, items[1].id)
        assertEquals(listOf("call_one", "call_two"), items.map(AgentRunTraceItem::key))
        assertEquals(setOf(AgentRunState.COMPLETED), items.map(AgentRunTraceItem::state).toSet())
    }
}
