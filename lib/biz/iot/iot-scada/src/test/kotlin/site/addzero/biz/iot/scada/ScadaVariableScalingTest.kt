package site.addzero.biz.iot.scada

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.assembly.assemblyMapper
import site.addzero.platform.core.ValidationException
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import kotlin.test.*

/**
 * 位号设备换算：工程量 = 系数 × 原始值 + 偏移。
 * 校验、点表与共享解释器三处必须给出同一结论，因此这里同时覆盖纯函数与真实 Node 解释器。
 */
class ScadaVariableScalingTest {
    private val header = VARIABLE_TABLE_HEADER.joinToString("\t")

    private fun deviceContent(content: Map<String, Any?> = emptyMap()): Map<String, Any?> =
        mapOf("type" to "number", "source" to "DEVICE", "deviceId" to "10", "key" to "current", "maxAgeMillis" to 60000L) + content

    @Test
    fun `数值型设备变量接受换算且默认值与省略等价`() {
        validateResource("VARIABLE", deviceContent(mapOf("engineering" to mapOf("scale" to 0.0125, "offset" to -50, "unit" to "A"))))

        // 显式写默认换算与不写完全等价：读取器把 1/0 归一成未配置。
        assertTrue(engineering(mapOf("engineering" to mapOf("scale" to 1, "offset" to 0))).empty)
        assertNull(engineering(mapOf("engineering" to mapOf("scale" to 1))).scale)
        assertNull(engineering(mapOf("engineering" to mapOf("offset" to 0))).offset)
        val scaled = engineering(mapOf("engineering" to mapOf("scale" to 2, "offset" to 1, "unit" to "℃")))
        assertEquals(2.0, scaled.scale)
        assertEquals(1.0, scaled.offset)
        assertFalse(scaled.empty)
    }

    @Test
    fun `换算只对数值型外部量变量开放`() {
        // 内部变量与计算变量的值本身就是工程量，配置换算会掩盖真实来源。
        val internal = assertFailsWith<ValidationException> {
            validateResource("VARIABLE", mapOf("type" to "number", "source" to "INTERNAL", "value" to 1, "engineering" to mapOf("scale" to 2)))
        }
        assertContains(internal.message.orEmpty(), "数值型设备点位或接口变量")
        assertFailsWith<ValidationException> {
            validateResource("VARIABLE", mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "1", "engineering" to mapOf("offset" to 2)))
        }
        // 文本设备变量没有线性换算语义。
        assertFailsWith<ValidationException> {
            validateResource("VARIABLE", mapOf("type" to "string", "source" to "DEVICE", "deviceId" to "10", "key" to "s", "engineering" to mapOf("scale" to 2)))
        }
        // 系数 0 会把量程压成一个点，非有限值与超限值都不能静默生效。
        for (engineering in listOf(mapOf("scale" to 0), mapOf("scale" to 1e13), mapOf("offset" to Double.POSITIVE_INFINITY))) {
            assertFailsWith<ValidationException> {
                validateResource("VARIABLE", deviceContent(mapOf("engineering" to engineering)))
            }
        }
        assertFailsWith<ValidationException> {
            validateResource("VARIABLE", deviceContent(mapOf("engineering" to mapOf("scale" to "0.5"))))
        }
    }

    @Test
    fun `点表换算列往返一致且默认换算与留空等价`() {
        val device = listOf(
            "current", "电流", "number", "设备", "", "10", "current", "60", "是", "", "", "",
            "A", "2", "0", "100", "一次侧电流", "", "", "", "", "", "0.0125", "-50",
        )
        val parsed = parseVariableTable("$header\n" + device.joinToString("\t"))
        assertTrue(parsed.list.isEmpty(), parsed.list.toString())
        assertEquals(
            mapOf(
                "description" to "一次侧电流", "unit" to "A", "decimals" to 2L,
                "rangeMin" to 0L, "rangeMax" to 100L, "scale" to 0.0125, "offset" to -50L,
            ),
            parsed.rows.single().content["engineering"],
        )
        val assets = parsed.rows.map { ScadaAsset(it.code, it.code, it.name, "VARIABLE", "1", it.content) }
        assertContains(exportVariableTable(assets), "\t0.0125\t-50")
        assertEquals(assets.single().content, parseVariableTable(exportVariableTable(assets)).rows.single().content)

        // 显式写默认换算与留空等价，不写入无意义内容。
        val explicit = parseVariableTable("$header\n" + (device.toMutableList().also { it[22] = "1"; it[23] = "0" }).joinToString("\t"))
        assertTrue(explicit.list.isEmpty(), explicit.list.toString())
        val block = explicit.rows.single().content["engineering"] as Map<*, *>
        assertFalse(block.containsKey("scale"))
        assertFalse(block.containsKey("offset"))

        // 非数值设备变量写换算、系数为 0、换算列不是数值都按整行问题报出，不落库。
        val internal = device.toMutableList().also { it[3] = "内部"; it[4] = "1"; it[5] = ""; it[6] = ""; it[7] = "" }
        val internalParsed = parseVariableTable("$header\n" + internal.joinToString("\t"))
        assertTrue(internalParsed.rows.isEmpty())
        assertContains(internalParsed.list.single().message, "数值型设备点位或接口变量")

        val zero = device.toMutableList().also { it[22] = "0" }
        val zeroParsed = parseVariableTable("$header\n" + zero.joinToString("\t"))
        assertTrue(zeroParsed.rows.isEmpty())
        assertContains(zeroParsed.list.single().message, "换算系数不能为 0")

        val text = device.toMutableList().also { it[23] = "偏移" }
        val textParsed = parseVariableTable("$header\n" + text.joinToString("\t"))
        assertTrue(textParsed.rows.isEmpty())
        assertContains(textParsed.list.single().message, "换算偏移应为数值")
    }

    @Test
    fun `真实解释器按换算式给出工程量且不改变质量语义`() = runBlocking {
        val now = 1_760_000_000_000L
        val evaluator = NodeScadaEvaluator(ScadaNodeSettings())

        fun input(engineering: String, sample: String) = """
            {"assets":[{"id":"1","code":"current","name":"电流","kind":"VARIABLE","revision":"1",
              "content":{"type":"number","source":"DEVICE","deviceId":"10","key":"current","maxAgeMillis":60000$engineering}}],
             "observations":$sample,"now":$now}
        """.trimIndent()

        fun observation(value: String, quality: String = "OK", at: Long = now) =
            """{"10":[{"id":"s1","sampledAt":"2026-10-13T00:00:00Z","sample":{"key":"current","value":$value,"quality":"$quality","sourceTimeMillis":$at}}]}"""

        val mapper = assemblyMapper
        // 解释器返回的是读数数组，这里按 JSON 读取单个读数，避免对 JsonNode 做类型推断。
        fun reading(json: String): Map<*, *> = (mapper.readValue(json, List::class.java).first() as Map<*, *>)
        val scaled = ""","engineering":{"scale":0.0125,"offset":-50,"unit":"A","rangeMin":0,"rangeMax":100}"""
        // 4 mA 对应 0 A，20 mA 对应满量程 100 A。
        val low = reading(evaluator.evaluate(input(scaled, observation("4000"))))
        assertEquals(0.0, (low["value"] as Number).toDouble(), 1e-9)
        assertEquals("GOOD", low["quality"])
        val high = reading(evaluator.evaluate(input(scaled, observation("12000"))))
        assertEquals(100.0, (high["value"] as Number).toDouble(), 1e-9)
        // 未配置换算时原始值原样输出，换算不是必经环节。
        val plain = reading(evaluator.evaluate(input("", observation("4000"))))
        assertEquals(4000.0, (plain["value"] as Number).toDouble(), 1e-9)
        // 质量与过期语义不受换算影响，坏值仍然是 null 而不是补零。
        val missing = reading(evaluator.evaluate(input(scaled, "{}")))
        assertEquals("MISSING", missing["quality"])
        assertNull(missing["value"])
        val stale = reading(evaluator.evaluate(input(scaled, observation("4000", at = now - 120000))))
        assertEquals("STALE", stale["quality"])
        assertNull(stale["value"])
        val bad = reading(evaluator.evaluate(input(scaled, observation("4000", quality = "BAD"))))
        assertEquals("BAD", bad["quality"])
        assertNull(bad["value"])
    }
}
