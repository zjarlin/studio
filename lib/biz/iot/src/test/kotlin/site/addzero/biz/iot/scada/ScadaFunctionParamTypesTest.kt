package site.addzero.biz.iot.scada

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.assembly.assemblyMapper
import site.addzero.platform.core.ValidationException
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import kotlin.test.*

/**
 * 函数参数类型契约：`paramTypes` 只声明同名参数的类型，调用方类型不符立即失败。
 * 校验、点表与共享解释器三处必须给出同一结论，因此这里同时覆盖纯函数与真实 Node 解释器。
 */
class ScadaFunctionParamTypesTest {
    private val header = FUNCTION_TABLE_HEADER.joinToString("\t")

    private fun functionContent(content: Map<String, Any?>): Map<String, Any?> =
        mapOf("params" to listOf("x"), "body" to "Scale = x * 2", "returns" to "number") + content

    @Test
    fun `参数类型契约只接受同名参数与三基本类型`() {
        validateResource("FUNCTION", functionContent(mapOf("paramTypes" to mapOf("x" to "number"))))
        // 未声明整块与未声明某个参数都表示不检查。
        validateResource("FUNCTION", functionContent(emptyMap()))
        validateResource("FUNCTION", functionContent(mapOf("paramTypes" to emptyMap<String, String>())))

        assertFailsWith<ValidationException> { validateResource("FUNCTION", functionContent(mapOf("paramTypes" to mapOf("y" to "number")))) }
        for (type in listOf("date", "any", "Number", "")) {
            assertFailsWith<ValidationException> { validateResource("FUNCTION", functionContent(mapOf("paramTypes" to mapOf("x" to type)))) }
        }
        assertFailsWith<ValidationException> { validateResource("FUNCTION", functionContent(mapOf("paramTypes" to listOf("number")))) }
    }

    @Test
    fun `函数点表参数类型列往返一致且默认契约与留空等价`() {
        val rows = listOf(
            listOf("Scale", "标定", "x, tag", "number", "Scale = x * 2", "x:number, tag:string"),
            listOf("Loose", "宽松", "x", "number", "Loose = x", ""),
        )
        val text = listOf(header).plus(rows.map { it.joinToString("\t") }).joinToString("\n")
        val parsed = parseFunctionTable(text)
        assertTrue(parsed.list.isEmpty(), parsed.list.toString())
        assertEquals(mapOf("x" to "number", "tag" to "string"), parsed.rows.first().content["paramTypes"])
        assertFalse(parsed.rows.last().content.containsKey("paramTypes"))

        val assets = parsed.rows.map { ScadaAsset(it.code, it.code, it.name, "FUNCTION", "1", it.content) }
        val exported = exportFunctionTable(assets)
        assertContains(exported.split('\n')[0], "参数类型")
        assertContains(exported, "\tx:number, tag:string")
        // 导出按标识排序，比较时同样按标识取内容，避免把顺序差当成内容差。
        val exportedRows = parseFunctionTable(exported).rows.associateBy { it.code }
        for (asset in assets) {
            assertEquals(asset.content, exportedRows.getValue(asset.code).content)
        }

        // 非法写法逐行报出，不落库：类型不在允许范围、参数不存在、缺冒号、重复。
        for (cell in listOf("x:date", "y:number", "x", "x:number, x:string")) {
            val bad = listOf(header, "Scale\t标定\tx\tnumber\tScale = x * 2\t$cell").joinToString("\n")
            val issues = parseFunctionTable(bad)
            assertTrue(issues.rows.isEmpty(), "应拒绝：$cell")
            assertTrue(issues.list.isNotEmpty(), "应记录问题：$cell")
        }
    }

    @Test
    fun `真实解释器按参数类型契约拒绝不符的实参`() = runBlocking {
        val evaluator = NodeScadaEvaluator(ScadaNodeSettings())
        val mapper = assemblyMapper

        fun assets(types: String) = """
            [{"id":"1","code":"Scale","name":"标定","kind":"FUNCTION","revision":"1",
              "content":{"params":["x","tag"],$types"body":"Scale = x * 2","returns":"number"}},
             {"id":"2","code":"scaled","name":"计算","kind":"VARIABLE","revision":"1",
              "content":{"type":"number","source":"EXPRESSION","expression":"Scale(3, \"a\")"}}]
        """.trimIndent()

        @Suppress("UNCHECKED_CAST")
        fun reading(json: String): Map<String, Any?> =
            (mapper.readValue(json, List::class.java).first { (it as Map<*, *>)["code"] == "scaled" }) as Map<String, Any?>

        val typed = """"paramTypes":{"x":"number","tag":"string"},"""
        val good = reading(evaluator.evaluate("""{"assets":${assets(typed)},"now":1760000000000}"""))
        assertEquals(6, (good["value"] as Number).toInt())
        assertEquals("GOOD", good["quality"])

        // 声明了契约后，字符串实参不再被静默转换。
        val wrongExpression = assets(typed).replace("Scale(3, \\\"a\\\")", "Scale(\\\"3\\\", \\\"a\\\")")
        val wrong = reading(evaluator.evaluate("""{"assets":$wrongExpression,"now":1760000000000}"""))
        assertEquals("BAD", wrong["quality"])
        assertTrue((wrong["message"] as String).contains("第 1 个参数 x 应为 number"), wrong["message"] as String)

        // 未声明契约时保持不检查，旧函数行为不变。
        val loose = reading(evaluator.evaluate("""{"assets":${assets("")},"now":1760000000000}"""))
        assertEquals("GOOD", loose["quality"])
        val looseWrong = reading(evaluator.evaluate("""{"assets":${assets("").replace("Scale(3, \\\"a\\\")", "Scale(\\\"3\\\", \\\"a\\\")")},"now":1760000000000}"""))
        assertEquals("GOOD", looseWrong["quality"])
    }
}
