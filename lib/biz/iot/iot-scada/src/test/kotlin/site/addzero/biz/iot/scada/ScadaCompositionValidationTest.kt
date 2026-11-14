package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import kotlin.test.assertFailsWith

class ScadaCompositionValidationTest {
    @Test
    fun `公开端口保留旋转缩放锚点与语义并拒绝悬空或伪造映射`() {
        val childPort = mapOf("id" to "in", "x" to 10, "y" to 20, "medium" to "process", "direction" to "in")
        val child = leaf("pump") + ("ports" to listOf(childPort))
        val base = group("group", child)
        val composition = base["composition"] as Map<*, *>
        val scene = composition["scene"] as Map<*, *>
        val node = (scene["nodes"] as List<*>).single() as Map<*, *>
        val mapping = mapOf("id" to "supply", "node" to "node_0", "port" to "in")
        val publicPort = childPort + mapOf("id" to "supply", "x" to 60, "y" to 50)
        val mapped = composition + mapOf(
            "portMappings" to listOf(mapping),
            "scene" to (scene + ("nodes" to listOf(node + mapOf("x" to 100, "y" to 30, "scale" to 2, "rotation" to 90)))),
        )
        val valid = base + mapOf("composition" to mapped, "ports" to listOf(publicPort))
        validateSymbolSnapshot(valid)
        for (mappings in listOf(null, "invalid", listOf(mapping + ("node" to "outside")),
            listOf(mapping + ("port" to "missing")), listOf(mapping, mapping),
            listOf(mapping, mapping + ("id" to "alias")), listOf(mapping + ("unknown" to true)))) {
            assertFailsWith<ValidationException> {
                validateSymbolSnapshot(valid + ("composition" to (mapped + ("portMappings" to mappings))))
            }
        }
        for (ports in listOf(emptyList(), listOf(publicPort + ("x" to 61)),
            listOf(publicPort + ("medium" to "air")), listOf(publicPort + ("direction" to "out")))) {
            assertFailsWith<ValidationException> { validateSymbolSnapshot(valid + ("ports" to ports)) }
        }
        for (badPort in listOf(childPort + ("direction" to "invalid"), childPort + ("medium" to 1),
            childPort + ("mechanical" to true))) {
            assertFailsWith<ValidationException> { validateSymbolSnapshot(leaf("bad") + ("ports" to listOf(badPort))) }
        }
    }

    @Test
    fun `嵌套八层可用九层拒绝且相同分支不误报环`() {
        var value = leaf("leaf")
        repeat(8) { value = group("group_$it", value) }
        validateSymbolSnapshot(value)
        assertFailsWith<ValidationException> { validateSymbolSnapshot(group("too_deep", value)) }
        validateSymbolSnapshot(group("branches", group("same", leaf("leaf")), 2))
        assertFailsWith<ValidationException> { validateSymbolSnapshot(group("same", leaf("same"))) }
    }

    @Test
    fun `实例展开计数包含重复分支和叶节点`() {
        validateSymbolSnapshot(group("limit", leaf("leaf"), 500))
        val nested = group("nested", leaf("leaf"), 250)
        assertFailsWith<ValidationException> { validateSymbolSnapshot(group("expanded", nested, 2)) }
    }

    @Test
    fun `整个快照受四MiB限制且HTML安全规则不会因嵌套放宽`() {
        val big = leaf("large") + ("html" to mapOf("source" to "<div>${"x".repeat(4 * 1024 * 1024)}</div>"))
        assertFailsWith<ValidationException> { validateSymbolSnapshot(group("big", big)) }
        val unsafe = leaf("unsafe") + ("html" to mapOf("source" to "<script src=\"https://example.test/remote.js\"></script>"))
        assertFailsWith<ValidationException> { validateSymbolSnapshot(group("sandbox", unsafe)) }
    }

    private fun leaf(code: String): Map<String, Any?> = mapOf(
        "code" to code, "category" to "process", "width" to 100, "height" to 100,
        "parts" to listOf(mapOf("id" to "body", "d" to "M0 0h100v100z", "fill" to "body", "stroke" to "outline", "strokeWidth" to 1)),
        "ports" to emptyList<Any>(), "signals" to emptyList<Any>(),
    )

    private fun group(code: String, child: Map<String, Any?>, count: Int = 1): Map<String, Any?> = leaf(code) + mapOf(
        "width" to 320, "height" to 240,
        "composition" to mapOf("version" to 1, "definitions" to listOf(child), "scene" to mapOf(
            "version" to 1, "width" to 320, "height" to 240,
            "nodes" to List(count) { mapOf("id" to "node_$it", "symbol" to child["code"], "x" to 0, "y" to 0, "scale" to 1, "rotation" to 0, "state" to "idle", "label" to "") },
            "shapes" to emptyList<Any>(), "connections" to emptyList<Any>(),
        )),
    )
}
