package site.addzero.biz.iot.scada

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import java.nio.file.Path
import kotlin.test.*

/**
 * 保存守卫：悬空引用与循环依赖必须在写入前整批拒绝，且只拦本次写入引入的违规。
 * 判定与运行期共用同一份共享解释器，因此不会出现「保存通过、运行期才 BAD」的偏差。
 */
class ScadaReferenceGuardTest {
    private val guard = ScadaReferenceGuard(NodeScadaEvaluator(ScadaNodeSettings()))

    @Test
    fun `守卫同时给出悬空引用与循环依赖`(): Unit = runBlocking {
        val assets = listOf(
            variable("a", mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "b + ghost")),
            variable("b", mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "a + 1")),
            variable("clean", mapOf("type" to "number", "source" to "INTERNAL", "value" to 1)),
        )
        val violations = guard.violations(assets)
        assertTrue(violations.any { it.contains("变量不存在：ghost") }, violations.toString())
        assertTrue(violations.any { it.startsWith("存在循环依赖：") && it.contains("a") && it.contains("b") }, violations.toString())
        assertFailsWith<ValidationException> { guard.requireIntact(assets) }
        // 只有干净资产时通过。
        guard.requireIntact(listOf(assets[2]))
    }

    @Test
    fun `只拦本次写入引入的违规不阻断租户里的既有脏数据`(): Unit = runBlocking {
        val legacy = variable("legacy", mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "ghost + 1"))
        val incoming = variable("fresh", mapOf("type" to "number", "source" to "INTERNAL", "value" to 2))
        // 未指定范围时全部检查；指定范围后只检查本次写入的标识。
        assertFailsWith<ValidationException> { guard.requireIntact(listOf(legacy, incoming)) }
        guard.requireIntact(listOf(legacy, incoming), scope = setOf("fresh"))
        assertFailsWith<ValidationException> { guard.requireIntact(listOf(legacy, incoming), scope = setOf("legacy")) }
    }

    @Test
    fun `解释器不可用时退化为确定性循环检测并拦住环路`(): Unit = runBlocking {
        val broken = object : site.addzero.studio.scada.runtime.ScadaEvaluator {
            override suspend fun evaluate(input: String): String = throw IllegalStateException("node 不可用")
        }
        val degraded = ScadaReferenceGuard(broken)
        val ring = listOf(
            variable("x", mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "y + 1")),
            variable("y", mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "x + 1")),
        )
        val violations = degraded.violations(ring)
        assertTrue(violations.any { it.startsWith("存在循环依赖：") }, violations.toString())
        // 字符串字面量与注释里的同名文本不算引用，不能凭正则误报环路。
        val quoted = listOf(
            variable("note", mapOf("type" to "string", "source" to "INTERNAL", "value" to "x")),
            variable("x", mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "'x' & \"x\"")),
        )
        assertTrue(degraded.violations(quoted).isEmpty(), degraded.violations(quoted).toString())
    }

    @Test
    fun `保存路径拒绝悬空引用与循环依赖且不留下半截写入`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("guard.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)

            val store = ScadaAssetStore(database, context, guard)
            // 变量点表整批替换：其中一行悬空引用必须让整批拒绝，且两个位号都不落库。
            val table = "标识\t名称\t类型\t来源\t值/表达式\nt1\t位号一\tnumber\t内部\t1\nt2\t位号二\tnumber\t计算\tghost + 1\n"
            val tableFailure = assertFailsWith<ValidationException> {
                store.saveVariableTable(ScadaTableSave(expectedRevision = "0", text = table))
            }
            assertTrue(tableFailure.message.orEmpty().contains("变量不存在：ghost"), tableFailure.message.orEmpty())
            assertTrue(store.state().assets.isEmpty(), store.state().assets.map { it.code }.toString())

            // 合法点表照常保存；随后点表里再引入悬空引用同样被拒绝，且不破坏已保存内容。
            val okTable = "标识\t名称\t类型\t来源\t值/表达式\nt1\t位号一\tnumber\t内部\t1\n"
            val saved = store.saveVariableTable(ScadaTableSave(expectedRevision = "0", text = okTable))
            val badUpdate = "标识\t名称\t类型\t来源\t值/表达式\nt1\t位号一\tnumber\t计算\tghost\n"
            assertFailsWith<ValidationException> {
                store.saveVariableTable(ScadaTableSave(expectedRevision = saved.revision, text = badUpdate))
            }
            assertEquals(1, store.state().assets.single { it.code == "t1" }.content["value"])
            // 悬空引用被拒绝，且租户里不留任何资产与修订。
            val failure = assertFailsWith<ValidationException> {
                store.saveResource(resource("ghostRef", mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "notExist + 1")))
            }
            assertTrue(failure.message.orEmpty().contains("变量不存在：notExist"), failure.message.orEmpty())
            assertTrue(store.state().assets.none { it.code == "ghostRef" }, store.state().assets.map { it.code }.toString())

            // 先保存 a，再保存引用 a 的 b，再试图把 a 改成引用 b —— 循环依赖被拒绝，a 保持原内容。
            val a = store.saveResource(resource("a", mapOf("type" to "number", "source" to "INTERNAL", "value" to 1))).assets.single { it.code == "a" }
            store.saveResource(resource("b", mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "a + 1")))
            val cycle = assertFailsWith<ValidationException> {
                store.saveResource(resource("a", mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "b + 1")).copy(id = a.id, expectedRevision = a.revision))
            }
            assertTrue(cycle.message.orEmpty().contains("循环依赖"), cycle.message.orEmpty())
            assertEquals(1, store.state().assets.single { it.code == "a" }.content["value"])
        }
    }

    @Test
    fun `图元范围不启动解释器也不序列化图元内容`(): Unit = runBlocking {
        var calls = 0
        val strict = ScadaReferenceGuard(object : ScadaEvaluator {
            override suspend fun evaluate(input: String): String {
                calls++
                throw IllegalStateException("图元范围不应启动解释器")
            }
        })
        // 单个复合图元的内联快照可达数 MB；这种内容一旦被序列化进解释器输入就是纯白工。
        val huge = "data:image/png;base64," + "A".repeat(1 shl 20)
        val symbol = ScadaAsset(
            "1", "custom_a", "复合图标", "SYMBOL", "3",
            mapOf("width" to 64, "height" to 64, "parts" to listOf(mapOf("id" to "icon", "image" to huge))),
        )
        assertTrue(strict.violations(listOf(symbol), scope = setOf("custom_a")).isEmpty())
        strict.requireIntact(listOf(symbol), scope = setOf("custom_a"))
        assertEquals(0, calls)
        // 范围里出现非图元就必须照旧送解释器，提前放行不能扩大到变量/控制逻辑。
        runCatching {
            strict.violations(
                listOf(symbol, variable("v", mapOf("type" to "number", "source" to "INTERNAL", "value" to 1))),
                scope = setOf("v"),
            )
        }
        assertEquals(1, calls)
    }

    private fun resource(code: String, content: Map<String, Any?>) = ScadaResourceSave(expectedRevision = "0", code = code, name = code, kind = "VARIABLE", content = content)

    private fun variable(code: String, content: Map<String, Any?>) = ScadaAsset(code, code, code, "VARIABLE", "1", content)
}
