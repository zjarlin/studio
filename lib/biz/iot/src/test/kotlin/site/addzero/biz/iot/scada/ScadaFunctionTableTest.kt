package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import kotlin.test.*

/** 函数点表的解析、计划与导出是纯函数，书写规则与变量表共用。 */
class ScadaFunctionTableTest {
    @Test
    fun `函数点表识别表头注释别名并解析参数返回类型`() {
        val text = """
            # 现场函数表
            函数标识	名称	参数	返回类型	函数体
            Scale	换算	x, gain	number	Scale = x * gain
            Greeting	问候		string	Greeting = "hi"
        """.trimIndent()
        val parsed = parseFunctionTable(text)
        assertTrue(parsed.list.isEmpty(), parsed.list.toString())
        assertEquals(2, parsed.rows.size)
        assertEquals(3, parsed.rows[0].line)
        assertEquals(mapOf("params" to listOf("x", "gain"), "body" to "Scale = x * gain", "returns" to "number"), parsed.rows[0].content)
        assertEquals(listOf<String>(), parsed.rows[1].content["params"])
        assertEquals("string", parsed.rows[1].content["returns"])
    }

    @Test
    fun `函数体里的引号是普通字符不会被当成字段引号吞掉`() {
        val text = listOf(
            FUNCTION_TABLE_HEADER.joinToString("\t"),
            "Greeting\t问候\t\tstring\tGreeting = \"hi\"",
            "Quoted\t带逗号\t\tstring\tQuoted = \"a,b\"",
            "Escaped\t带引号\t\tstring\tEscaped = \"say \"\"hi\"\"\"",
        ).joinToString("\n")
        val parsed = parseFunctionTable(text)
        assertTrue(parsed.list.isEmpty(), parsed.list.toString())
        assertEquals("Greeting = \"hi\"", parsed.rows.single { it.code == "Greeting" }.content["body"])
        assertEquals("Quoted = \"a,b\"", parsed.rows.single { it.code == "Quoted" }.content["body"])
        assertEquals("Escaped = \"say \"\"hi\"\"\"", parsed.rows.single { it.code == "Escaped" }.content["body"])
        // 导出再用表格读回来时，引号与转义必须原样保留。
        val assets = parsed.rows.map { ScadaAsset(it.code, it.code, it.name, "FUNCTION", "1", it.content) }
        val reimported = parseFunctionTable(exportFunctionTable(assets))
        assertTrue(reimported.list.isEmpty(), reimported.list.toString())
        for (asset in assets) {
            assertEquals(asset.content, reimported.rows.single { it.code == asset.code }.content)
        }
    }

    @Test
    fun `逗号分隔的函数表用引号包裹参数列并且返回类型可省略`() {
        val text = """
            标识,名称,参数,返回类型,函数体
            Scale,换算,"x, gain",,Scale = x * gain
        """.trimIndent()
        val parsed = parseFunctionTable(text)
        assertTrue(parsed.list.isEmpty(), parsed.list.toString())
        assertEquals(listOf("x", "gain"), parsed.rows.single().content["params"])
        // 返回类型留空按 number 处理，与变量表默认类型同样的宽松度。
        assertEquals("number", parsed.rows.single().content["returns"])
    }

    @Test
    fun `函数点表逐行报出问题并保留行号`() {
        fun row(vararg cells: String) = cells.joinToString("\t")
        val text = listOf(
            FUNCTION_TABLE_HEADER.joinToString("\t"),
            row("", "缺标识", "x", "number", "F = x"),
            row("noName", "", "x", "number", "F = x"),
            row("noBody", "空函数体", "x", "number", ""),
            row("badReturn", "返回类型错", "x", "text", "F = x"),
            row("badParam", "参数非法", "1x", "number", "F = x"),
            row("manyParams", "参数过多", (1..17).joinToString(", ") { "p$it" }, "number", "F = p1"),
        ).joinToString("\n")
        val parsed = parseFunctionTable(text)
        assertTrue(parsed.rows.isEmpty())
        assertEquals(listOf(2, 3, 4, 5, 6, 7), parsed.list.map { it.line })
        assertContains(parsed.list[0].message, "缺少函数标识")
        assertContains(parsed.list[1].message, "缺少函数名称")
        assertContains(parsed.list[2].message, "函数体不能为空")
        assertContains(parsed.list[3].message, "请指定函数返回类型")
        assertContains(parsed.list[4].message, "资产标识需使用字母、数字和下划线")
        assertContains(parsed.list[5].message, "函数最多支持 16 个不重名的参数")
    }

    @Test
    fun `函数计划区分新增修改未变化并阻止重复与变量重名`() {
        val existing = listOf(
            function("Scale", "换算", mapOf("params" to listOf("x", "gain"), "body" to "Scale = x * gain", "returns" to "number")),
            function("Offset", "偏移", mapOf("params" to listOf("x"), "body" to "Offset = x + 1", "returns" to "number")),
            ScadaAsset("9", "temperature", "温度", "VARIABLE", "1", mapOf("type" to "number", "source" to "INTERNAL", "value" to 10L)),
        )
        fun row(vararg cells: String) = cells.joinToString("\t")
        val text = listOf(
            FUNCTION_TABLE_HEADER.joinToString("\t"),
            row("Scale", "换算", "x, gain", "number", "Scale = x * gain"),
            row("Offset", "偏移量", "x", "number", "Offset = x + 1"),
            row("Double", "加倍", "x", "number", "Double = x * 2"),
            row("Double", "重复", "x", "number", "Double = x * 3"),
            row("temperature", "与变量重名", "x", "number", "F = x"),
        ).joinToString("\n")
        val plan = planFunctionTable(text, existing, "7")
        assertEquals("7", plan.revision)
        assertEquals(1, plan.unchanged)
        assertEquals(1, plan.updates)
        assertEquals(1, plan.creates)
        assertEquals(2, plan.invalid)
        assertFalse(plan.canSave)
        assertEquals(listOf("UNCHANGED", "UPDATE", "CREATE", "INVALID", "INVALID"), plan.rows.map { it.action })
        assertTrue(plan.issues.any { it.code == "Double" && it.message.contains("重复") })
        assertTrue(plan.issues.any { it.code == "temperature" && it.message.contains("变量或大屏重名") })
    }

    @Test
    fun `函数点表导出再次导入保持相同定义并拒绝多行函数体`() {
        val assets = listOf(
            function("Scale", "换算", mapOf("params" to listOf("x", "gain"), "body" to "Scale = x * gain", "returns" to "number")),
            function("Greet", "问候", mapOf("params" to emptyList<String>(), "body" to "Greet = \"hi\"", "returns" to "string")),
            ScadaAsset("7", "temperature", "温度", "VARIABLE", "1", mapOf("type" to "number", "source" to "INTERNAL", "value" to 1L)),
        )
        val text = exportFunctionTable(assets)
        assertEquals(FUNCTION_TABLE_HEADER, splitRow(text.lineSequence().first(), '\t'))
        assertFalse(text.contains("temperature"))
        val parsed = parseFunctionTable(text)
        assertTrue(parsed.list.isEmpty(), parsed.list.toString())
        assertEquals(assets[0].content, parsed.rows.single { it.code == "Scale" }.content)
        assertEquals(assets[1].content, parsed.rows.single { it.code == "Greet" }.content)
        val plan = planFunctionTable(text, assets, "1")
        assertTrue(plan.canSave)
        assertEquals(2, plan.unchanged)

        val multiline = assets.take(1).map { it.copy(content = it.content + ("body" to "Scale = x\ngain")) }
        val failure = assertFailsWith<ValidationException> { exportFunctionTable(multiline) }
        assertContains(failure.message.orEmpty(), "Scale")
    }

    private fun function(code: String, name: String, content: Map<String, Any?>) =
        ScadaAsset(code, code, name, "FUNCTION", "1", content)
}
