package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import kotlin.test.assertFailsWith

/**
 * 图元装饰：背景、边框、阴影与整体透明度只描述外框，不读读数，因此不要求绑定。
 * 校验与前端 decoration.mjs 同一份范围，两边任何一侧放宽都会让保存结果与画布不一致。
 */
class ScadaDrawingDecorationTest {
    private fun content(decoration: Any?, hidden: Any? = null, node: Boolean = false): Map<String, Any?> {
        val objectValue = buildMap<String, Any?> {
            put("id", if (node) "pump1" else "shape")
            if (node) {
                put("symbol", "centrifugal-pump")
            } else {
                put("kind", "rectangle")
            }
            if (decoration != null) put("decoration", decoration)
            if (hidden != null) put("hidden", hidden)
        }
        return mapOf(
            "scadaDrawing" to mapOf(
                "nodes" to if (node) listOf(objectValue) else emptyList<Any>(),
                "shapes" to if (node) emptyList<Any>() else listOf(objectValue),
            )
        )
    }

    private val full = mapOf(
        "enabled" to true,
        "opacity" to 0.8,
        "background" to mapOf("color" to "#0b1a29", "radius" to 12, "padding" to 8),
        "border" to mapOf("color" to "#38bdf8", "width" to 2, "radius" to 10, "dash" to 4),
        "shadow" to mapOf("color" to "#000000", "blur" to 16, "x" to 2, "y" to 6, "alpha" to 0.4),
    )

    private fun validate(value: Map<String, Any?>) = validateDrawingReferences(value, emptyList())

    @Test
    fun `形状与符号图元都能挂完整装饰且不需要绑定`() {
        validate(content(full))
        validate(content(full, node = true))
        // 空对象等价于未配置，避免界面开关关掉后留下一个「空装饰」导致保存失败。
        validate(content(emptyMap<String, Any?>()))
        validate(content(mapOf("background" to mapOf("color" to "none"))))
    }

    @Test
    fun `装饰的未知字段一律拒绝`() {
        assertFailsWith<ValidationException> { validate(content(mapOf("script" to "x"))) }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("background" to mapOf("color" to "#0b1a29", "script" to "x"))))
        }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("border" to mapOf("color" to "#38bdf8", "opacity" to 0.5))))
        }
    }

    @Test
    fun `背景允许透明衬底而边框与阴影只接受实色`() {
        validate(content(mapOf("background" to mapOf("color" to "none"))))
        assertFailsWith<ValidationException> {
            validate(content(mapOf("border" to mapOf("color" to "none"))))
        }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("shadow" to mapOf("color" to "none"))))
        }
        // 三位缩写与颜色名都不能落库：画布与导出只认六位十六进制。
        assertFailsWith<ValidationException> {
            validate(content(mapOf("background" to mapOf("color" to "#fff"))))
        }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("border" to mapOf("color" to "red"))))
        }
    }

    @Test
    fun `装饰数值必须落在画布支持范围内`() {
        assertFailsWith<ValidationException> { validate(content(mapOf("opacity" to 0.1))) }
        assertFailsWith<ValidationException> { validate(content(mapOf("opacity" to 1.5))) }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("background" to mapOf("radius" to 65))))
        }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("background" to mapOf("padding" to 33))))
        }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("border" to mapOf("width" to 17))))
        }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("shadow" to mapOf("blur" to 65))))
        }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("shadow" to mapOf("alpha" to 1.5))))
        }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("shadow" to mapOf("x" to 65))))
        }
        // 非有限值不能靠 Double 的自动转换混进来。
        assertFailsWith<ValidationException> {
            validate(content(mapOf("opacity" to Double.NaN)))
        }
    }

    @Test
    fun `装饰三段必须是对象`() {
        assertFailsWith<ValidationException> { validate(content("not-an-object")) }
        assertFailsWith<ValidationException> { validate(content(listOf(full))) }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("background" to "#0b1a29")))
        }
        assertFailsWith<ValidationException> {
            validate(content(mapOf("shadow" to listOf(1, 2))))
        }
    }

    @Test
    fun `设计态隐藏标记只接受布尔值`() {
        validate(content(null, hidden = true))
        validate(content(full, hidden = false, node = true))
        assertFailsWith<ValidationException> { validate(content(null, hidden = "true")) }
    }
}
