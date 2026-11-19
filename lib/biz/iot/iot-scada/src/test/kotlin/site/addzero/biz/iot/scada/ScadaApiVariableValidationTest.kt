package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import kotlin.test.*

/**
 * 接口变量的形状校验、引用关系与点表往返。
 * 三条约束缺一不可：能选中接口、删接口前能被拦住、导入导出不丢取值声明。
 */
class ScadaApiVariableValidationTest {
    private fun content(content: Map<String, Any?> = emptyMap()): Map<String, Any?> =
        mapOf("type" to "number", "source" to "API", "api" to "speed_api", "path" to "data.speed") + content

    @Test
    fun `接口变量需要接口标识 取值路径与有效期`() {
        validateResource("VARIABLE", content())
        // 整包与下标路径都合法；数值型接口变量可以配置换算（原始量到工程量）。
        validateResource("VARIABLE", content(mapOf("path" to "$")))
        validateResource("VARIABLE", content(mapOf("path" to "data.trend[0].value", "engineering" to mapOf("scale" to 0.1))))
        // 响应根是数组时（列表类接口）路径从下标开始，与图元绑定同一套语法。
        // 这条曾经被拒：试读面板把 `[0].name` 填进路径，保存必然失败。
        validateResource("VARIABLE", content(mapOf("path" to "[0].name")))
        validateResource("VARIABLE", content(mapOf("path" to "[0]")))
        validateResource("VARIABLE", content(mapOf("path" to "[12].addr.city")))
        for (invalid in listOf(
            content(mapOf("api" to "")),
            content(mapOf("api" to "1bad")),
            content(mapOf("path" to "data.speed + 1")),
            content(mapOf("path" to "")),
            content(mapOf("maxAgeMillis" to 100)),
            content(mapOf("maxAgeMillis" to 3_600_001)),
        )) {
            assertFailsWith<ValidationException> { validateResource("VARIABLE", invalid) }
        }
        assertContains(
            assertFailsWith<ValidationException> { validateResource("VARIABLE", content(mapOf("api" to ""))) }.message.orEmpty(),
            "接口变量需要选择接口资产",
        )
        // 文本接口变量没有线性换算语义，与设备点位同一口径。
        assertFailsWith<ValidationException> {
            validateResource("VARIABLE", content(mapOf("type" to "string", "engineering" to mapOf("scale" to 2))))
        }
    }

    @Test
    fun `删除接口前能识别变量引用`() {
        val api = ScadaAsset("9", "speed_api", "转速接口", "API", "1", mapOf("method" to "GET", "url" to "https://example.test/speed"))
        val variable = ScadaAsset("1", "speed", "转速", "VARIABLE", "1", content())
        assertTrue(references(variable, api))
        assertFalse(references(variable, api.copy(code = "other_api")))
        assertFalse(references(variable, api.copy(kind = "VARIABLE")))
        // 设备点位与内部变量不引用接口资产。
        assertFalse(references(variable.copy(content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 1)), api))
    }

    @Test
    fun `点表导入导出不丢接口取值声明`() {
        val header = VARIABLE_TABLE_HEADER.joinToString("\t")
        val row = listOf("speed", "转速", "number", "接口", "", "", "", "15", "是", "", "", "", "r/min", "0", "", "", "", "", "", "", "", "", "", "", "speed_api", "data.speed")
        val parsed = parseVariableTable("$header\n" + row.joinToString("\t"))
        assertTrue(parsed.list.isEmpty(), parsed.list.toString())
        val asset = ScadaAsset("1", "speed", "转速", "VARIABLE", "1", parsed.rows.single().content)
        assertEquals(
            mapOf("type" to "number", "source" to "API", "api" to "speed_api", "path" to "data.speed", "maxAgeMillis" to 15000L,
                "engineering" to mapOf("unit" to "r/min", "decimals" to 0L)),
            asset.content,
        )
        assertEquals(asset.content, parseVariableTable(exportVariableTable(listOf(asset))).rows.single().content)
        // 缺接口标识或路径的行整行报错，不落库成「来源对但永远取不到值」的变量。
        val missing = row.toMutableList().also { it[25] = "" }
        val broken = parseVariableTable("$header\n" + missing.joinToString("\t"))
        assertTrue(broken.rows.isEmpty())
        assertContains(broken.list.single().message, "接口变量需同时填写接口标识与取值路径")
    }
}
