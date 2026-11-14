package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import kotlin.test.assertFailsWith

class ScadaDrawingFbdTest {
    private fun node(id: String, symbol: String) = mapOf("id" to id, "symbol" to symbol)
    private fun line(from: String, to: String, port: String = "a") = mapOf(
        "kind" to "data", "from" to mapOf("node" to from, "port" to "out"),
        "to" to mapOf("node" to to, "port" to port),
    )
    private fun validate(nodes: List<Map<String, Any>>, lines: List<Map<String, Any>>) {
        validateDrawingFbd(mapOf("scadaDrawing" to mapOf("nodes" to nodes, "connections" to lines)))
    }

    @Test
    fun `计算输出与工艺图元可共存并保留旧图`() {
        validate(listOf(node("a", "fbd-constant"), node("tank", "vertical-tank")), listOf(line("a", "tank", "data:fillFraction")))
        validate(listOf(node("a", "fbd-constant"), node("pump", "centrifugal-pump")), listOf(line("a", "pump", "data:speed")))
        validateDrawingFbd(mapOf("scadaDrawing" to mapOf("nodes" to emptyList<Any>())))
    }

    @Test
    fun `拒绝环和重复输入`() {
        val nodes = listOf(node("a", "fbd-add"), node("b", "fbd-add"))
        assertFailsWith<ValidationException> { validate(nodes, listOf(line("a", "b"), line("b", "a"))) }
        assertFailsWith<ValidationException> { validate(nodes, listOf(line("a", "b"), line("a", "b"))) }
    }

    @Test
    fun `拒绝错误类型及不存在的端口`() {
        val nodes = listOf(node("a", "fbd-boolean"), node("b", "fbd-add"))
        assertFailsWith<ValidationException> { validate(nodes, listOf(line("a", "b"))) }
        assertFailsWith<ValidationException> { validate(nodes, listOf(line("a", "b", "unknown"))) }
        assertFailsWith<ValidationException> {
            validate(listOf(node("a", "fbd-boolean"), node("pump", "centrifugal-pump")), listOf(line("a", "pump", "data:speed")))
        }
    }

    @Test
    fun `拒绝绑定冲突未知功能块和设备写入目标`() {
        val source = node("a", "fbd-source")
        val target = node("tank", "vertical-tank")
        assertFailsWith<ValidationException> { validate(listOf(source, target + ("binding" to mapOf("variableId" to "1"))), listOf(line("a", "tank", "data:value"))) }
        assertFailsWith<ValidationException> { validate(listOf(source, target + ("input" to mapOf("mode" to "value"))), listOf(line("a", "tank", "data:value"))) }
        assertFailsWith<ValidationException> { validate(listOf(node("a", "fbd-script")), emptyList()) }
    }
}
