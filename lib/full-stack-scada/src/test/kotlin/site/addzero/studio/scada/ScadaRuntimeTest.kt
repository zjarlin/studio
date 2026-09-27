package site.addzero.studio.scada

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import org.junit.jupiter.api.Test
import site.addzero.studio.scada.contract.ScadaFlowConnection
import site.addzero.studio.scada.contract.ScadaFlowDocument
import site.addzero.studio.scada.contract.ScadaFlowNode
import site.addzero.studio.scada.contract.ScadaFlowNodeType
import site.addzero.studio.scada.internal.ScadaRuntime
import site.addzero.studio.scada.internal.evaluateExpression
import kotlin.test.assertEquals

class ScadaRuntimeTest {
    @Test
    fun `表达式只解析变量与字面量`() {
        val values = mapOf<String, kotlinx.serialization.json.JsonElement?>("temperature" to JsonPrimitive(42))

        assertEquals(JsonPrimitive(42), evaluateExpression("temperature", values))
        assertEquals(JsonPrimitive(7.5), evaluateExpression("7.5", values))
        assertEquals(JsonPrimitive("abc"), evaluateExpression("'abc'", values))
        assertEquals(null, evaluateExpression("__import__('os')", values))
    }

    @Test
    fun `流程按条件端口执行分支`() = runBlocking {
        val document = ScadaFlowDocument(
            nodes = listOf(
                ScadaFlowNode("inject", ScadaFlowNodeType.INJECT, config = buildJsonObject {
                    put("variable", JsonPrimitive("flag"))
                    put("value", JsonPrimitive(true))
                }),
                ScadaFlowNode("condition", ScadaFlowNodeType.CONDITION, config = buildJsonObject {
                    put("expression", JsonPrimitive("flag"))
                }),
                ScadaFlowNode("running", ScadaFlowNodeType.LOG, config = buildJsonObject {
                    put("message", JsonPrimitive("running"))
                }),
                ScadaFlowNode("stopped", ScadaFlowNodeType.LOG, config = buildJsonObject {
                    put("message", JsonPrimitive("stopped"))
                }),
            ),
            connections = listOf(
                ScadaFlowConnection("a", "inject", "out", "condition", "in"),
                ScadaFlowConnection("b", "condition", "true", "running", "in"),
                ScadaFlowConnection("c", "condition", "false", "stopped", "in"),
            ),
        )

        val result = ScadaRuntime().execute("demo", "flow", document)

        assertEquals(listOf("running"), result.logs.filter { it.level == "INFO" }.map { it.nodeId })
    }
}
