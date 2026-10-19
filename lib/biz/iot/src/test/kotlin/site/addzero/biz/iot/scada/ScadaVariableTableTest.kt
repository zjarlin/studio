package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import kotlin.test.*

/** 点表解析、计划与导出是纯函数；这里只验证规则本身，不接触数据库。 */
class ScadaVariableTableTest {
    @Test
    fun `点表识别表头注释中差别名并按声明类型解析值`() {
        val text = """
            # 现场点表
            变量标识,名称,类型,来源,值/表达式
            temperature,温度,数值,内部,10
            switchOn,启停,布尔,内部,开
            computed,补偿后,number,计算,temperature + 1
        """.trimIndent()
        val parsed = parseVariableTable(text)
        assertTrue(parsed.list.isEmpty())
        assertEquals(3, parsed.rows.size)
        assertEquals(3, parsed.rows[0].line)
        assertEquals(mapOf("type" to "number", "source" to "INTERNAL", "value" to 10L), parsed.rows[0].content)
        assertEquals(true, parsed.rows[1].content["value"])
        assertEquals("temperature + 1", parsed.rows[2].content["expression"])
    }

    @Test
    fun `点表逐行报出问题并保留行号与标识`() {
        val text = """
            标识	名称	类型	来源	值/表达式	设备	点位	有效秒数
            	缺标识	number	内部	1
            badType	坏类型	时间	内部	1
            mismatch	类型不符	number	内部	坏值
            deviceOnly	设备变量	number	设备		99
            aged	过期	number	设备		99	temperature	0
        """.trimIndent()
        val parsed = parseVariableTable(text)
        assertTrue(parsed.rows.isEmpty())
        assertEquals(listOf(2, 3, 4, 5, 6), parsed.list.map { it.line })
        assertContains(parsed.list[0].message, "缺少变量标识")
        assertContains(parsed.list[1].message, "类型")
        assertContains(parsed.list[2].message, "值需与声明类型一致")
        assertContains(parsed.list[3].message, "设备标识与点位标识")
        assertContains(parsed.list[4].message, "有效秒数")
    }

    @Test
    fun `计划区分新增修改未变化并阻止重复重名和设备越权`() {
        val existing = listOf(
            variable("temperature", "温度", mapOf("type" to "number", "source" to "INTERNAL", "value" to 10L)),
            variable("pressure", "压力", mapOf("type" to "number", "source" to "INTERNAL", "value" to 10L)),
            ScadaAsset("9", "Scale", "换算", "FUNCTION", "1", mapOf("params" to listOf("x"), "body" to "Scale = x", "returns" to "number")),
        )
        val text = """
            标识	名称	类型	来源	值/表达式	设备	点位	有效秒数
            temperature	温度	number	内部	10
            pressure	压力	number	内部	25
            flow	流量	number	内部	5
            flow	重复	number	内部	6
            Scale	与函数重名	number	内部	1
            sample	设备采样	number	设备		99	temperature	30
        """.trimIndent()
        val plan = planVariableTable(text, existing, setOf("99"), "7")
        assertEquals("7", plan.revision)
        assertEquals(1, plan.unchanged)
        assertEquals(1, plan.updates)
        assertEquals(2, plan.creates)
        assertEquals(2, plan.invalid)
        assertFalse(plan.canSave)
        assertEquals(listOf("UNCHANGED", "UPDATE", "CREATE", "INVALID", "INVALID", "CREATE"), plan.rows.map { it.action })
        assertTrue(plan.issues.any { it.code == "flow" && it.message.contains("重复") })
        assertTrue(plan.issues.any { it.code == "Scale" && it.message.contains("重名") })
        val foreign = """
            标识	名称	类型	来源	值/表达式	设备	点位	有效秒数
            sample	设备采样	number	设备		98	temperature	30
        """.trimIndent()
        val denied = planVariableTable(foreign, existing, setOf("99"), "7")
        assertEquals("INVALID", denied.rows.single().action)
        assertTrue(denied.issues.any { it.message.contains("设备不属于当前项目") })
    }

    @Test
    fun `变量数量达到上限时计划拒绝新增`() {
        val existing = (1..1000).map { variable("tag$it", "位号$it", mapOf("type" to "number", "source" to "INTERNAL", "value" to 1L)) }
        val text = """
            标识	名称	类型	来源	值/表达式
            overflow	溢出	number	内部	1
        """.trimIndent()
        val plan = planVariableTable(text, existing, emptySet(), "1")
        assertFalse(plan.canSave)
        assertTrue(plan.issues.any { it.message.contains("1000") })
    }

    @Test
    fun `导出的点表可以再次导入并保持相同定义`() {
        val assets = listOf(
            variable("temperature", "温度", mapOf("type" to "number", "source" to "INTERNAL", "value" to 10L)),
            variable("label", "名称,带逗号", mapOf("type" to "string", "source" to "INTERNAL", "value" to "含\"引号\"的文本")),
            variable("sample", "设备采样", mapOf("type" to "number", "source" to "DEVICE", "deviceId" to "99", "key" to "temperature", "maxAgeMillis" to 30000L)),
            ScadaAsset("7", "Scale", "换算", "FUNCTION", "1", mapOf("params" to listOf("x"), "body" to "Scale = x", "returns" to "number")),
        )
        val text = exportVariableTable(assets)
        assertFalse(text.contains("Scale"))
        assertEquals(VARIABLE_TABLE_HEADER, splitRow(text.lineSequence().first(), '\t'))
        val parsed = parseVariableTable(text)
        assertTrue(parsed.list.isEmpty())
        assertEquals(listOf("label", "sample", "temperature"), parsed.rows.map { it.code })
        assertEquals(assets[1].content, parsed.rows[0].content)
        assertEquals(assets[2].content, parsed.rows[1].content)
        assertEquals(assets[0].content, parsed.rows[2].content)
        val plan = planVariableTable(text, assets, setOf("99"), "1")
        assertEquals(3, plan.unchanged)
        assertTrue(plan.canSave)
    }

    @Test
    fun `点表归档开关与死区往返一致且显式默认不产生修订`() {
        val assets = listOf(
            variable("temperature", "温度", mapOf("type" to "number", "source" to "INTERNAL", "value" to 20L,
                "history" to mapOf("enabled" to true, "deadband" to 0.5))),
            variable("muted", "停归档", mapOf("type" to "number", "source" to "INTERNAL", "value" to 5L,
                "history" to mapOf("enabled" to false))),
            variable("explicit", "显式默认", mapOf("type" to "number", "source" to "INTERNAL", "value" to 1L,
                "history" to mapOf("enabled" to true))),
            variable("slow", "周期归档", mapOf("type" to "string", "source" to "INTERNAL", "value" to "运行",
                "history" to mapOf("enabled" to true, "intervalSeconds" to 60L))),
            variable("archive", "长保留", mapOf("type" to "number", "source" to "INTERNAL", "value" to 9L,
                "history" to mapOf("enabled" to true, "retentionDays" to 730L))),
            variable("level", "液位", mapOf("type" to "number", "source" to "INTERNAL", "value" to 42.5,
                "engineering" to mapOf("description" to "高位水箱", "unit" to "m", "decimals" to 1L, "rangeMin" to 0L, "rangeMax" to 100L))),
        )
        val text = exportVariableTable(assets)
        assertEquals(VARIABLE_TABLE_COLUMNS, VARIABLE_TABLE_HEADER.size)
        assertContains(text, "是\t0.5")
        assertContains(text, "否")
        val parsed = parseVariableTable(text)
        assertTrue(parsed.list.isEmpty(), parsed.list.toString())
        assertEquals(assets[0].content, parsed.rows.single { it.code == "temperature" }.content)
        assertEquals(assets[1].content, parsed.rows.single { it.code == "muted" }.content)
        // 显式写出的默认归档（开、无死区）与省略等价，重新导入不会产生虚假修改。
        assertEquals(mapOf("type" to "number", "source" to "INTERNAL", "value" to 1L), parsed.rows.single { it.code == "explicit" }.content)
        assertEquals(assets[3].content, parsed.rows.single { it.code == "slow" }.content)
        assertEquals(assets[4].content, parsed.rows.single { it.code == "archive" }.content)
        assertEquals(assets[5].content, parsed.rows.single { it.code == "level" }.content)
        assertContains(text, "\t是\t\t60\t")
        assertContains(text, "\t是\t\t\t730")
        assertContains(text, "\t是\t\t\t\tm\t1\t0\t100\t高位水箱")
        val plan = planVariableTable(text, assets, emptySet(), "1")
        assertTrue(plan.canSave)
        assertEquals(6, plan.unchanged)
    }

    @Test
    fun `点表拒绝非法归档列`() {
        fun row(vararg cells: String) = cells.joinToString("\t")
        val text = listOf(
            VARIABLE_TABLE_HEADER.joinToString("\t"),
            row("badSwitch", "归档错", "number", "内部", "1", "", "", "", "也许"),
            row("badDeadband", "死区超范围", "number", "内部", "1", "", "", "", "是", "-1"),
            row("textDeadband", "文本死区", "boolean", "内部", "true", "", "", "", "是", "0.5"),
            row("notNumber", "死区非数值", "number", "内部", "1", "", "", "", "是", "很快"),
            row("halfInterval", "周期半秒", "number", "内部", "1", "", "", "", "是", "", "1.5"),
            row("longInterval", "周期超范围", "number", "内部", "1", "", "", "", "是", "", "90000"),
            row("badInterval", "周期非数值", "number", "内部", "1", "", "", "", "是", "", "很久"),
            row("zeroRetention", "保留零天", "number", "内部", "1", "", "", "", "是", "", "", "0"),
            row("longRetention", "保留超范围", "number", "内部", "1", "", "", "", "是", "", "", "5000"),
            row("halfRetention", "保留半天", "number", "内部", "1", "", "", "", "是", "", "", "1.5"),
            row("badRetention", "保留非数值", "number", "内部", "1", "", "", "", "是", "", "", "很久"),
        ).joinToString("\n")
        val parsed = parseVariableTable(text)
        assertTrue(parsed.rows.isEmpty())
        assertEquals(listOf(2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12), parsed.list.map { it.line })
        assertContains(parsed.list[0].message, "归档开关应为")
        assertContains(parsed.list[1].message, "0 至 1e12")
        assertContains(parsed.list[2].message, "只有数值变量可以配置历史归档死区")
        assertContains(parsed.list[3].message, "归档死区应为数值")
        assertContains(parsed.list[4].message, "归档周期应为 1 至 86400 之间的整数秒")
        assertContains(parsed.list[5].message, "归档周期应为 1 至 86400 之间的整数秒")
        assertContains(parsed.list[6].message, "归档周期应为整数秒")
        assertContains(parsed.list[7].message, "归档保留天数应为 1 至 3650 之间的整数")
        assertContains(parsed.list[8].message, "归档保留天数应为 1 至 3650 之间的整数")
        assertContains(parsed.list[9].message, "归档保留天数应为 1 至 3650 之间的整数")
        assertContains(parsed.list[10].message, "保留天数应为整数")
    }

    @Test
    fun `位号工程属性列往返一致并拒绝非法量程与小数位`() {
        fun row(vararg cells: String) = cells.joinToString("\t")
        val text = listOf(
            VARIABLE_TABLE_HEADER.joinToString("\t"),
            row("level", "液位", "number", "内部", "42.5", "", "", "", "是", "", "", "", "m", "1", "0", "100", "高位水箱"),
            row("state", "状态", "string", "内部", "运行", "", "", "", "是", "", "", "", "", "", "", "", ""),
            row("badDecimals", "小数位错", "number", "内部", "1", "", "", "", "是", "", "", "", "", "7"),
            row("halfDecimals", "小数位半格", "number", "内部", "1", "", "", "", "是", "", "", "", "", "1.5"),
            row("badRange", "量程反了", "number", "内部", "1", "", "", "", "是", "", "", "", "", "", "100", "0"),
            row("textRange", "文本量程", "string", "内部", "运行", "", "", "", "是", "", "", "", "", "", "0", "100"),
            row("outside", "初值越界", "number", "内部", "200", "", "", "", "是", "", "", "", "", "", "0", "100"),
            row("notNumber", "量程非数值", "number", "内部", "1", "", "", "", "是", "", "", "", "", "", "低", "高"),
        ).joinToString("\n")
        val parsed = parseVariableTable(text)
        assertEquals(2, parsed.rows.size)
        assertEquals(mapOf("description" to "高位水箱", "unit" to "m", "decimals" to 1L, "rangeMin" to 0L, "rangeMax" to 100L), parsed.rows[0].content["engineering"])
        assertFalse(parsed.rows[1].content.containsKey("engineering"))
        assertEquals(listOf(4, 5, 6, 7, 8, 9), parsed.list.map { it.line })
        assertContains(parsed.list[0].message, "小数位应为 0 至 6 之间的整数")
        assertContains(parsed.list[1].message, "小数位应为 0 至 6 之间的整数")
        assertContains(parsed.list[2].message, "量程上限不能小于下限")
        assertContains(parsed.list[3].message, "只有数值变量可以配置量程")
        assertContains(parsed.list[4].message, "内部变量初值高于量程上限")
        assertContains(parsed.list[5].message, "量程下限应为数值")

        val assets = parsed.rows.map { ScadaAsset(it.code, it.code, it.name, "VARIABLE", "1", it.content) }
        val reimported = parseVariableTable(exportVariableTable(assets))
        assertTrue(reimported.list.isEmpty(), reimported.list.toString())
        for (asset in assets) {
            assertEquals(asset.content, reimported.rows.single { it.code == asset.code }.content)
        }
    }

    @Test
    fun `报警限列往返一致并拒绝顺序与等级错误`() {
        fun row(vararg cells: String) = cells.joinToString("\t")
        val text = listOf(
            VARIABLE_TABLE_HEADER.joinToString("\t"),
            // 等级列大小写不敏感，这里写大写以便下面的替换定位到同一段文本。
            row("level", "液位", "number", "内部", "50", "", "", "", "是", "", "", "", "m", "1", "0", "100", "高位水箱", "0", "10", "90", "100", "ALARM"),
        ).joinToString("\n")
        val parsed = parseVariableTable(text)
        assertTrue(parsed.list.isEmpty(), parsed.list.toString())
        assertEquals(
            mapOf("level" to "ALARM", "lolo" to 0L, "lo" to 10L, "hi" to 90L, "hihi" to 100L),
            parsed.rows.single().content["alarm"],
        )
        val assets = parsed.rows.map { ScadaAsset(it.code, it.code, it.name, "VARIABLE", "1", it.content) }
        val exported = exportVariableTable(assets)
        assertContains(exported, "\t0\t10\t90\t100\tALARM")
        val reimported = parseVariableTable(exported)
        assertTrue(reimported.list.isEmpty(), reimported.list.toString())
        assertEquals(assets.single().content, reimported.rows.single().content)

        // 低限 90 大于高限 10：顺序校验必须逐行拒绝（18/19 列分别是低限与高限）。
        val badOrder = text.replace("\t0\t10\t90\t100\tALARM", "\t\t90\t10\t\tALARM")
        val order = parseVariableTable(badOrder)
        assertTrue(order.rows.isEmpty(), order.rows.toString())
        assertContains(order.list.single().message, "报警限顺序")
        val badLevel = text.replace("\tALARM", "\tHIGH")
        val level = parseVariableTable(badLevel)
        assertTrue(level.rows.isEmpty())
        assertContains(level.list.single().message, "报警等级")
        val badBound = text.replace("\t90\t100\tALARM", "\t很高\t100\tALARM")
        val bound = parseVariableTable(badBound)
        assertTrue(bound.rows.isEmpty())
        assertContains(bound.list.single().message, "高限 应为数值")
    }

    @Test
    fun `变量文本里的引号与逗号按原样保留`() {
        val text = listOf(
            VARIABLE_TABLE_HEADER.joinToString("\t"),
            "label\t文本\tstring\t内部\t含\"引号\"的文本",
            "expression\t计算\tnumber\t计算\tLen(\"a,b\")",
        ).joinToString("\n")
        val parsed = parseVariableTable(text)
        assertTrue(parsed.list.isEmpty(), parsed.list.toString())
        assertEquals("含\"引号\"的文本", parsed.rows.single { it.code == "label" }.content["value"])
        assertEquals("Len(\"a,b\")", parsed.rows.single { it.code == "expression" }.content["expression"])
    }

    @Test
    fun `含换行的文本值拒绝导出并说明原因`() {
        val assets = listOf(variable("note", "备注", mapOf("type" to "string", "source" to "INTERNAL", "value" to "第一行\n第二行")))
        val failure = assertFailsWith<ValidationException> { exportVariableTable(assets) }
        assertContains(failure.message.orEmpty(), "note")
    }

    @Test
    fun `空表与超限输入被拒绝`() {
        assertFailsWith<ValidationException> { parseVariableTable("   ") }
        assertFailsWith<ValidationException> { parseVariableTable("# 只有注释\n") }
        assertFailsWith<ValidationException> { parseVariableTable("标识\t名称\n" + (1..5001).joinToString("\n") { "tag$it\t位号$it\tnumber\t内部\t1" }) }
        assertFailsWith<ValidationException> { parseVariableTable("x".repeat(256 * 1024 + 1)) }
    }

    private fun variable(code: String, name: String, content: Map<String, Any?>) =
        ScadaAsset(code, code, name, "VARIABLE", "1", content)
}
