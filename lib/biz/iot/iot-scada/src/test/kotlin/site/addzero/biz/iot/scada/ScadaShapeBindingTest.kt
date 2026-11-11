package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.execute
import site.addzero.biz.iot.project.ProjectAccess
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import site.addzero.platform.core.ValidationException
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class ScadaShapeBindingTest {
    private val variable = ScadaAsset("1", "temperature", "温度", "VARIABLE", "1", emptyMap())
    private val drawing = mapOf<String, Any?>(
        "scadaDrawing" to mapOf("nodes" to emptyList<Any>(), "shapes" to listOf(
            mapOf("id" to "text", "kind" to "text", "binding" to mapOf("variableId" to "1")),
            mapOf("id" to "device", "kind" to "rectangle", "binding" to mapOf("deviceId" to "99", "key" to "t")),
        )),
    )
    private val screen = ScadaAsset("2", "screen", "画面", "SCREEN", "1", drawing)

    @Test
    fun `形状变量必须属于项目并进入删除保护`() {
        validateDrawingReferences(drawing, listOf(variable))
        assertFailsWith<ValidationException> { validateDrawingReferences(drawing, emptyList()) }
        assertTrue(references(screen, variable))
        assertFalse(references(screen, variable.copy(id = "3")))
    }

    @Test
    fun `属性变化规则需要绑定并拒绝危险颜色空效果与非法区间`() {
        fun content(rule: Any?, binding: Boolean = true): Map<String, Any?> = mapOf(
            "scadaDrawing" to mapOf("nodes" to emptyList<Any>(), "shapes" to listOf(
                mapOf("id" to "shape", "binding" to if (binding) mapOf("variableId" to "1") else null,
                    "appearanceRules" to rule)
            ))
        )
        validateDrawingReferences(content(listOf(mapOf("operator" to "gte", "value" to 80, "fill" to "#ef4444"))), listOf(variable))
        assertFailsWith<ValidationException> { validateDrawingReferences(content(listOf(mapOf("operator" to "gte", "value" to 80, "fill" to "red"))), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content(listOf(mapOf("operator" to "gte", "value" to 80, "fill" to 4))), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content(listOf(mapOf("operator" to "gte", "value" to 80, "fill" to "#ef4444", "hidden" to "false"))), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content(listOf(mapOf("operator" to "gte", "value" to 80, "fill" to "#ef4444", "script" to "anything"))), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content(listOf(mapOf("operator" to "between", "value" to 20, "value2" to 10, "hidden" to true))), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content(listOf(mapOf("operator" to "gte", "value" to 80, "hidden" to true)), false), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content("not-a-list"), listOf(variable)) }
    }

    @Test
    fun `几何动画需要变量绑定且输入输出量程均有限制`() {
        fun content(animation: Any?, binding: Boolean = true, origin: Any? = null): Map<String, Any?> = mapOf(
            "scadaDrawing" to mapOf("nodes" to emptyList<Any>(), "shapes" to listOf(
                mapOf("id" to "shape", "binding" to if (binding) mapOf("variableId" to "1") else null,
                    "animations" to animation, "animationOrigin" to origin)
            ))
        )
        val valid = mapOf("scale" to mapOf("inputMin" to 0, "inputMax" to 100, "outputMin" to 0.5, "outputMax" to 2, "axis" to "x"))
        validateDrawingReferences(content(valid, origin = mapOf("x" to 0.5, "y" to 0.25)), listOf(variable))
        assertFailsWith<ValidationException> { validateDrawingReferences(content(valid, false), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content(mapOf("script" to "x")), listOf(variable)) }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("x" to mapOf("inputMin" to 10, "inputMax" to 10, "outputMin" to 0, "outputMax" to 10))), listOf(variable))
        }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("scale" to mapOf("inputMin" to 0, "inputMax" to 10, "outputMin" to 0, "outputMax" to 9))), listOf(variable))
        }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("scale" to mapOf("inputMin" to 0, "inputMax" to 10, "outputMin" to 1, "outputMax" to 2, "axis" to "z"))), listOf(variable))
        }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("x" to mapOf("inputMin" to 0, "inputMax" to 10, "outputMin" to 0, "outputMax" to 20)), origin = mapOf("x" to 0.5, "y" to 0.5)), listOf(variable))
        }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(valid, origin = mapOf("x" to 1.1, "y" to 0.5)), listOf(variable))
        }
    }

    @Test
    fun `符号图元的几何动画与形状共用同一套约束`() {
        fun content(animation: Any?, binding: Boolean = true, origin: Any? = null): Map<String, Any?> = mapOf(
            "scadaDrawing" to mapOf("shapes" to emptyList<Any>(), "nodes" to listOf(
                mapOf("id" to "n1", "symbol" to "centrifugal-pump", "binding" to if (binding) mapOf("variableId" to "1") else null,
                    "animations" to animation, "animationOrigin" to origin)
            ))
        )
        val valid = mapOf("rotation" to mapOf("inputMin" to 0, "inputMax" to 100, "outputMin" to 0, "outputMax" to 180))
        validateDrawingReferences(content(valid, origin = mapOf("x" to 0.5, "y" to 0.5)), listOf(variable))
        assertFailsWith<ValidationException> { validateDrawingReferences(content(valid, false), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content(mapOf("skew" to valid.getValue("rotation"))), listOf(variable)) }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("scale" to mapOf("inputMin" to 0, "inputMax" to 10, "outputMin" to 0, "outputMax" to 9))), listOf(variable))
        }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("x" to mapOf("inputMin" to 0, "inputMax" to 10, "outputMin" to 0, "outputMax" to 20)), origin = mapOf("x" to 0.5, "y" to 0.5)), listOf(variable))
        }
    }

    @Test
    fun `文本形状输出格式受类型和白名单约束`() {
        fun content(output: Any?, kind: String = "text"): Map<String, Any?> = mapOf(
            "scadaDrawing" to mapOf("nodes" to emptyList<Any>(), "shapes" to listOf(
                mapOf("id" to "shape", "kind" to kind, "binding" to mapOf("variableId" to "1"), "output" to output)
            ))
        )
        validateDrawingReferences(content(mapOf("mode" to "numeric", "alignment" to "right", "decimals" to 3, "integerDigits" to 4, "numberFormat" to "scientific")), listOf(variable))
        validateDrawingReferences(content(mapOf("mode" to "discrete", "trueText" to "开", "falseText" to "关")), listOf(variable))
        validateDrawingReferences(content(mapOf("mode" to "string", "alignment" to "left")), listOf(variable))
        assertFailsWith<ValidationException> { validateDrawingReferences(content(mapOf("mode" to "expression", "script" to "x")), listOf(variable)) }
        validateDrawingReferences(content(mapOf("mode" to "numeric", "numberFormat" to "hex")), listOf(variable))
        assertFailsWith<ValidationException> { validateDrawingReferences(content(mapOf("mode" to "string", "alignment" to "justify")), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content(mapOf("mode" to "auto"), "rectangle"), listOf(variable)) }
    }

    @Test
    fun `文本排版配置受溢出换行白名单和字号下限约束`() {
        fun content(output: Any?, fontSize: Int = 24): Map<String, Any?> = mapOf(
            "scadaDrawing" to mapOf("nodes" to emptyList<Any>(), "shapes" to listOf(
                mapOf("id" to "shape", "kind" to "text", "fontSize" to fontSize,
                    "binding" to mapOf("variableId" to "1"), "output" to output)
            ))
        )
        validateDrawingReferences(
            content(mapOf("mode" to "string", "overflow" to "ellipsis", "wrap" to "break", "autoFit" to true, "minFontSize" to 12)),
            listOf(variable),
        )
        validateDrawingReferences(
            content(mapOf("mode" to "string", "overflow" to "hide", "wrap" to "none", "autoFit" to false, "minFontSize" to 6)),
            listOf(variable),
        )
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("mode" to "string", "overflow" to "scroll")), listOf(variable))
        }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("mode" to "string", "wrap" to "justify")), listOf(variable))
        }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("mode" to "string", "autoFit" to "yes")), listOf(variable))
        }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("mode" to "string", "minFontSize" to 4)), listOf(variable))
        }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("mode" to "string", "minFontSize" to 2.5)), listOf(variable))
        }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("mode" to "string", "autoFit" to true, "minFontSize" to 40), fontSize = 24), listOf(variable))
        }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("mode" to "string", "overflow" to "hide", "css" to "clip")), listOf(variable))
        }
    }

    @Test
    fun `交互输入必须绑定目标并受模式量程安全区和优先级约束`() {
        fun content(input: Any?, binding: Boolean = true): Map<String, Any?> = mapOf(
            "scadaDrawing" to mapOf("nodes" to emptyList<Any>(), "shapes" to listOf(
                mapOf("id" to "shape", "kind" to "rectangle",
                    "binding" to if (binding) mapOf("variableId" to "1") else null, "input" to input)
            ))
        )
        val valid = mapOf(
            "mode" to "slider", "valueType" to "number", "direction" to "vertical",
            "minimum" to 0, "maximum" to 100, "step" to 0.5,
            "safeMinimum" to 10, "safeMaximum" to 90, "travel" to 320,
            "priority" to 80, "confirm" to true,
        )
        validateDrawingReferences(content(valid), listOf(variable))
        assertFailsWith<ValidationException> { validateDrawingReferences(content(valid, false), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content(valid + ("safeMinimum" to -1)), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content(valid + ("priority" to 256)), listOf(variable)) }
        assertFailsWith<ValidationException> { validateDrawingReferences(content(valid + ("html" to "script")), listOf(variable)) }
        assertFailsWith<ValidationException> {
            validateDrawingReferences(content(mapOf("mode" to "slider", "valueType" to "boolean")), listOf(variable))
        }
        validateDrawingReferences(
            content(mapOf("mode" to "value", "valueType" to "string", "priority" to 1)),
            listOf(variable),
        )
    }

    @Test
    fun `工程包以标识交换形状变量并恢复目标身份`() {
        val bundle = exportBundle(listOf(variable, screen), emptyMap(), "1", 1000)
        val content = bundle.assets.single { it.kind == "SCREEN" }.content
        assertEquals(mapOf("variableCode" to "temperature"), binding(content, 0))
        assertEquals(mapOf("deviceId" to "99", "key" to "t"), binding(content, 1))
        val restored = fromBundleContent(content, mapOf("temperature" to "20"))
        assertEquals(mapOf("variableId" to "20"), binding(restored, 0))
        assertEquals(mapOf("variableId" to "1"), binding(drawing, 0))
        assertFailsWith<ValidationException> { fromBundleContent(content, emptyMap()) }
    }

    @Test
    fun `跨项目引入重映射形状变量而不改写源文档`() {
        val mapped = screen.importContent(mapOf("1" to "20"))
        assertEquals(mapOf("variableId" to "20"), binding(mapped, 0))
        assertEquals(mapOf("deviceId" to "99", "key" to "t"), binding(mapped, 1))
        assertEquals(mapOf("variableId" to "1"), binding(drawing, 0))
        assertFailsWith<ValidationException> { screen.importContent(emptyMap()) }
    }

    @Test
    fun `SQLite 保存拒绝跨项目形状设备并保护被引用的变量`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("shape.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES (10,'项目甲','PROJECT',CURRENT_TIMESTAMP,3),(20,'项目乙','PROJECT',CURRENT_TIMESTAMP,3)")
                connection.execute("INSERT INTO iot_project_do_user_mapping VALUES(10,1)")
                connection.execute("INSERT INTO iot_device(id,name,node_type,project_id,create_time) VALUES(99,'本项目设备','DEVICE',10,CURRENT_TIMESTAMP),(88,'其他项目设备','DEVICE',20,CURRENT_TIMESTAMP)")
            }
            val store = ScadaAssetStore(database, ProjectAccess(source, context), context)
            fun deviceDrawing(deviceId: String) = mapOf("id" to "device", "name" to "设备画面",
                "scadaDrawing" to mapOf("nodes" to emptyList<Any>(), "shapes" to listOf(
                    mapOf("id" to "text", "binding" to mapOf("deviceId" to deviceId, "key" to "power")))))
            val before = store.state("10")
            assertFailsWith<AuthorizationException> {
                store.saveDrawings("10", ScadaDrawingSave(before.revision, listOf(deviceDrawing("88")), emptyMap()))
            }
            assertEquals(before, store.state("10"))
            val saved = store.saveDrawings("10", ScadaDrawingSave(before.revision, listOf(deviceDrawing("99")), emptyMap()))
            assertEquals("device", saved.assets.single().code)
            val withVariable = store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "temperature", name = "温度", kind = "VARIABLE",
                content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 21)))
            val point = withVariable.assets.single { it.kind == "VARIABLE" }
            val view = mapOf("id" to "screen", "name" to "温度画面", "scadaDrawing" to mapOf("nodes" to emptyList<Any>(), "shapes" to listOf(
                mapOf("id" to "text", "binding" to mapOf("variableId" to point.id)))))
            val bound = store.saveDrawings("10", ScadaDrawingSave(withVariable.revision, listOf(view), emptyMap()))
            assertFailsWith<BusinessException> { store.deleteResource("10", ScadaResourceDelete(point.id, point.revision)) }
            assertEquals(bound, store.state("10"))
        }
    }

    private fun binding(content: Map<String, Any?>, index: Int): Map<*, *> {
        val document = content["scadaDrawing"] as Map<*, *>
        val shape = (document["shapes"] as List<*>)[index] as Map<*, *>
        return shape["binding"] as Map<*, *>
    }
}
