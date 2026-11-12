package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import kotlin.test.assertFailsWith

class ScadaDrawingDataSourcesTest {
    private val resource = mapOf("kind" to "resource", "code" to "orders", "mode" to "field", "field" to "amount", "recordId" to "42")
    private fun drawing(binding: Map<String, Any>, input: Any? = null) = mapOf("scadaDrawing" to mapOf("shapes" to listOf(mapOf("binding" to binding, "input" to input))))

    @Test
    fun `业务字段与历史引用可保存但不得混入写入目标`() {
        validateDrawingDataSources(drawing(mapOf("source" to resource, "openOnClick" to true)))
        validateDrawingDataSources(drawing(mapOf("source" to mapOf("kind" to "history", "deviceId" to "7", "key" to "motor.current", "windowMillis" to 3600000, "limit" to 100))))
        assertFailsWith<ValidationException> { validateDrawingDataSources(drawing(mapOf("source" to resource, "deviceId" to "7"))) }
        assertFailsWith<ValidationException> { validateDrawingDataSources(drawing(mapOf("source" to resource), mapOf("mode" to "value"))) }
    }

    @Test
    fun `拒绝任意接口地址危险字段与超范围历史`() {
        assertFailsWith<ValidationException> { validateDrawingDataSources(drawing(mapOf("source" to (resource + ("url" to "https://example.com"))))) }
        assertFailsWith<ValidationException> { validateDrawingDataSources(drawing(mapOf("source" to (resource + ("field" to "__proto__"))))) }
        assertFailsWith<ValidationException> { validateDrawingDataSources(drawing(mapOf("openOnClick" to "true"))) }
        assertFailsWith<ValidationException> { validateDrawingDataSources(drawing(mapOf("source" to mapOf("kind" to "history", "deviceId" to "7", "key" to "current", "windowMillis" to 3600000, "limit" to 101)))) }
    }
}
