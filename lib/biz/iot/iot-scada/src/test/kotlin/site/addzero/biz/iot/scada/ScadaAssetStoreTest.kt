package site.addzero.biz.iot.scada

import io.ktor.client.request.*
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.biz.iot.runtimeMetadataSnapshot
import site.addzero.biz.iot.scada.generated.controller.IotScadaAssetController
import site.addzero.platform.core.*
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import site.addzero.iot.runtime.DeviceSessionRegistry
import java.nio.file.Path
import java.util.concurrent.Executors
import kotlin.test.*

class ScadaAssetStoreTest {
    @Test
    fun `导入预览不初始化目标租户且重复预览不改变状态`(@TempDir directory: Path) {
        fixture(directory) { _, context, store ->
            store.saveResource(variable())
            val bundle = store.exportBundle()
            context.tenant = 2
            val before = store.state()
            assertFalse(before.initialized)
            repeat(2) {
                val plan = store.planBundle(bundle)
                assertTrue(plan.canImport)
                assertEquals(1, plan.creates)
                assertEquals(before, store.state())
            }
            assertEquals(1, store.importBundle(bundle).created)
            assertTrue(store.state().initialized)
        }
    }

    @Test
    fun `画面事件验证白名单并跟踪脚本流程与画面引用`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            store.saveResource(ScadaResourceSave(
                expectedRevision = "0", code = "event_script", name = "事件脚本", kind = "SCRIPT",
                content = mapOf("source" to "result = 42"),
            ))
            store.saveResource(ScadaResourceSave(
                expectedRevision = "0", code = "event_flow", name = "事件流程", kind = "FLOW",
                content = mapOf(
                    "version" to 1,
                    "nodes" to listOf(mapOf("nodeId" to "entry", "type" to "INJECT", "config" to mapOf("value" to 1))),
                    "connections" to emptyList<Any>(),
                ),
            ))
            store.saveDrawings(ScadaDrawingSave(store.state().revision, listOf(
                mapOf("id" to "screen_a", "name" to "画面甲", "scadaDrawing" to mapOf(
                    "nodes" to emptyList<Any>(),
                    "shapes" to listOf(mapOf(
                        "id" to "button", "kind" to "rectangle", "eventBindings" to listOf(
                            mapOf("event" to "POINTER_HOLD", "reactionMillis" to 9999, "equivalentKey" to "Ctrl+KeyA", "actions" to listOf(
                                mapOf("type" to "RUN_SCRIPT", "scriptCode" to "event_script"),
                                mapOf("type" to "RUN_FLOW", "flowKey" to "event_flow"),
                                mapOf("type" to "OPEN_SCREEN", "screenKey" to "screen_b"),
                            )),
                        ),
                    )),
                )),
                mapOf("id" to "screen_b", "name" to "画面乙", "scadaDrawing" to mapOf("nodes" to emptyList<Any>())),
            ), emptyMap()))
            val screen = store.state().assets.single { it.kind == "SCREEN" && it.code == "screen_a" }
            assertTrue(references(screen, store.state().assets.single { it.code == "event_script" }))
            assertTrue(references(screen, store.state().assets.single { it.code == "event_flow" }))
            assertTrue(references(screen, store.state().assets.single { it.code == "screen_b" }))
            assertFailsWith<BusinessException> {
                store.deleteResource(ScadaResourceDelete(
                    store.state().assets.single { it.code == "event_script" }.id,
                    store.state().assets.single { it.code == "event_script" }.revision,
                ))
            }
            val invalid = mapOf("id" to "invalid", "name" to "非法画面", "scadaDrawing" to mapOf(
                "nodes" to emptyList<Any>(), "shapes" to listOf(mapOf(
                    "id" to "bad", "kind" to "rectangle", "eventBindings" to listOf(mapOf(
                        "event" to "POINTER_HOLD", "reactionMillis" to 10000,
                        "actions" to listOf(mapOf("type" to "EVAL", "source" to "unsafe")),
                    )),
                )),
            ))
            assertFailsWith<ValidationException> {
                store.saveDrawings(ScadaDrawingSave(store.state().revision, listOf(invalid), emptyMap()))
            }
        }
    }

    @Test
    fun `接口资产保存 Postman 配方并被画面 HTTP 动作引用`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val saved = store.saveResource(ScadaResourceSave(
                expectedRevision = "0", code = "alarm_hook", name = "告警回调", kind = "API",
                content = mapOf(
                    "method" to "POST",
                    "url" to "https://example.test/hook/{{deviceId}}",
                    "headers" to mapOf("X-Trace" to "{{trace}}"),
                    "body" to "{\"active\":true}",
                ),
            )).assets.single()
            assertEquals("API", saved.kind)
            for (content in listOf(
                mapOf("method" to "FTP", "url" to "https://example.test"),
                mapOf("method" to "GET", "url" to "ftp://example.test"),
                mapOf("method" to "POST", "url" to "https://user@example.test"),
                mapOf("method" to "GET", "url" to "https://example.test", "body" to "{}"),
                mapOf("method" to "POST", "url" to "https://example.test", "headers" to mapOf("Host" to "x")),
            )) {
                assertFailsWith<ValidationException> {
                    store.saveResource(ScadaResourceSave(
                        expectedRevision = store.state().revision, code = "bad_api", name = "坏接口", kind = "API", content = content,
                    ))
                }
            }
            store.saveDrawings(ScadaDrawingSave(store.state().revision, listOf(
                mapOf("id" to "screen_api", "name" to "接口画面", "scadaDrawing" to mapOf(
                    "nodes" to emptyList<Any>(),
                    "shapes" to listOf(mapOf(
                        "id" to "hook", "kind" to "rectangle", "eventBindings" to listOf(
                            mapOf("event" to "CLICK", "actions" to listOf(
                                mapOf("type" to "HTTP_REQUEST", "apiKey" to "alarm_hook", "value" to mapOf("deviceId" to "99")),
                            )),
                        ),
                    )),
                )),
            ), emptyMap()))
            val screen = store.state().assets.single { it.kind == "SCREEN" && it.code == "screen_api" }
            assertTrue(references(screen, saved))
            assertFailsWith<BusinessException> {
                store.deleteResource(ScadaResourceDelete(saved.id, saved.revision))
            }
            // 直接地址与接口资产二选一：两个都填的画面事件不能保存。
            assertFailsWith<ValidationException> {
                store.saveDrawings(ScadaDrawingSave(store.state().revision, listOf(
                    mapOf("id" to "screen_bad", "name" to "坏画面", "scadaDrawing" to mapOf(
                        "nodes" to emptyList<Any>(),
                        "shapes" to listOf(mapOf(
                            "id" to "hook", "kind" to "rectangle", "eventBindings" to listOf(
                                mapOf("event" to "CLICK", "actions" to listOf(
                                    mapOf("type" to "HTTP_REQUEST", "apiKey" to "alarm_hook", "target" to "https://example.test"),
                                )),
                            ),
                        )),
                    )),
                ), emptyMap()))
            }
        }
    }

    @Test
    fun `FBD 与 SFC 控制逻辑按租户保存修订导出并恢复`(@TempDir directory: Path) {
        fixture(directory) { database, _, store ->
            val content = mapOf(
                "version" to 1,
                "fbd" to mapOf(
                    "tags" to listOf(mapOf("key" to "run", "value" to "true")),
                    "blocks" to listOf(mapOf("id" to "permit", "type" to "AND", "inputs" to mapOf("a" to "#run", "b" to "=TRUE"))),
                ),
                "sfc" to mapOf(
                    "tags" to emptyList<Any>(),
                    "steps" to listOf(mapOf("id" to "idle", "type" to "INITIAL")),
                    "transitions" to emptyList<Any>(),
                ),
            )
            val saved = store.saveResource(ScadaResourceSave(
                expectedRevision = "0", code = "control_main", name = "控制逻辑", kind = "CONTROL_LOGIC", content = content,
            )).assets.single()
            assertEquals("CONTROL_LOGIC", saved.kind)
            assertEquals("1", saved.revision)

            val changed = content + ("fbd" to mapOf("tags" to emptyList<Any>(), "blocks" to emptyList<Any>()))
            val updated = store.saveResource(ScadaResourceSave(
                id = saved.id, expectedRevision = saved.revision, code = saved.code, name = saved.name,
                kind = saved.kind, content = changed,
            )).assets.single()
            assertEquals("2", updated.revision)
            assertEquals(changed, store.exportBundle().assets.single { it.kind == "CONTROL_LOGIC" }.content)
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "invalid_control", name = "坏逻辑", kind = "CONTROL_LOGIC",
                    content = content + ("fbd" to mapOf("tags" to emptyList<Any>(), "blocks" to listOf(mapOf("id" to "bad", "type" to "EVAL", "inputs" to emptyMap<String, String>()))))))
            }
            assertEquals(1, store.state().assets.size)


            val stale = assertFailsWith<BusinessException> {
                store.saveResource(ScadaResourceSave(
                    id = saved.id, expectedRevision = saved.revision, code = saved.code, name = saved.name,
                    kind = saved.kind, content = content,
                ))
            }
            assertEquals(409, stale.code)
            store.deleteResource(ScadaResourceDelete(updated.id, updated.revision))
            val archived = store.archived("CONTROL_LOGIC", 1, 10).list.single()
            val restored = store.restoreResource(ScadaResourceRestore(archived.id, archived.revision)).assets.single()
            assertEquals(updated.id, restored.id)
            assertEquals(changed, restored.content)
        }
    }

    @Test
    fun `全局图库图元持久化并阻止删除其它租户画面使用的图元`(@TempDir directory: Path) {
        fixture(directory) { _, context, store ->
            val content = mapOf(
                "category" to "项目设备", "width" to 128, "height" to 128,
                "parts" to listOf(mapOf("id" to "icon", "image" to "data:image/png;base64,iVBORw0KGgo=",
                    "x" to 8, "y" to 8, "width" to 112, "height" to 112)),
                "ports" to listOf(mapOf("id" to "in", "x" to 0, "y" to 64), mapOf("id" to "out", "x" to 128, "y" to 64)),
                "signals" to listOf("running", "alarm"),
            )
            val symbol = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_pump",
                name = "自定义泵", kind = "SYMBOL", content = content)).assets.single()
            val screen = mapOf("id" to "process", "name" to "工艺画面", "scadaDrawing" to mapOf(
                "nodes" to listOf(mapOf("id" to "pump", "symbol" to symbol.code)), "connections" to emptyList<Any>()))
            context.tenant = 2
            val saved = store.saveDrawings(ScadaDrawingSave(store.state().revision, listOf(screen), emptyMap()))
            context.tenant = 1
            val blocked = assertFailsWith<BusinessException> {
                store.deleteResource(ScadaResourceDelete(symbol.id, symbol.revision))
            }
            assertEquals(409, blocked.code)
            assertContains(blocked.message.orEmpty(), "1 项")
            assertFalse(blocked.message.orEmpty().contains("工艺画面"))
            context.tenant = 2
            store.saveDrawings(ScadaDrawingSave(saved.revision, emptyList(), emptyMap()))
            context.tenant = 1
            val archivedState = store.deleteResource(ScadaResourceDelete(symbol.id, symbol.revision))
            assertTrue(archivedState.assets.isEmpty())
            val archived = store.archived("SYMBOL", 1, 20).list.single()
            val restored = store.restoreResource(ScadaResourceRestore(archived.id, archived.revision)).assets.single()
            assertEquals(symbol.id, restored.id)
            assertEquals(content, restored.content)
        }
    }

    @Test
    fun `项目图库拒绝外链图片和未加前缀的标识`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val external = mapOf("category" to "项目设备", "width" to 128, "height" to 128,
                "parts" to listOf(mapOf("id" to "icon", "image" to "https://example.com/pump.png",
                    "x" to 0, "y" to 0, "width" to 128, "height" to 128)),
                "ports" to emptyList<Any>(), "signals" to emptyList<Any>())
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_external",
                    name = "外链", kind = "SYMBOL", content = external))
            }
            val embedded = external + ("parts" to listOf(mapOf("id" to "icon",
                "image" to "data:image/png;base64,iVBORw0KGgo=", "x" to 0, "y" to 0, "width" to 128, "height" to 128)))
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "pump",
                    name = "无前缀", kind = "SYMBOL", content = embedded))
            }
        }
    }

    @Test
    fun `HTML 图元保存参数和内联脚本并拒绝与模板并存`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val content = mapOf(
                "category" to "项目设备", "width" to 128, "height" to 128,
                "parts" to listOf(mapOf("id" to "html_frame", "d" to "M0 0H128V128H0Z",
                    "fill" to "none", "stroke" to "none", "strokeWidth" to 0)),
                "ports" to emptyList<Any>(), "signals" to emptyList<Any>(),
                "html" to mapOf(
                    "source" to "<div style=\"color:var(--sym-accent)\">{{ label }}</div>",
                    "parameters" to listOf(mapOf("name" to "label", "type" to "string", "value" to "1# 泵")),
                ),
            )
            val saved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_card",
                name = "HTML 卡片", kind = "SYMBOL", content = content)).assets.single()
            assertEquals(content, saved.content)

            // Vue 风格指令与 <template> 外壳是编辑期编译的写法，存储边界只校验可执行内容。
            val directives = content + ("html" to mapOf(
                "source" to "<div><template v-for=\"row in rows\"><b v-if=\"row.on\">{{ row.name }}</b></template></div>",
                "parameters" to emptyList<Any?>()))
            val directiveSaved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_directive",
                name = "指令图元", kind = "SYMBOL", content = directives)).assets
                .first { it.code == "custom_directive" }
            assertEquals((directives["html"] as Map<*, *>)["source"], (directiveSaved.content["html"] as Map<*, *>)["source"])

            val withScript = content + ("html" to mapOf(
                "source" to "<div>{{ statusText }} {{ temp }}</div>",
                "parameters" to emptyList<Any?>(),
                "script" to "temp = value\nstatusText = temp > 80 ? \"高温\" : \"正常\"",
            ))
            val scriptSaved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_script_value",
                name = "取值脚本", kind = "SYMBOL", content = withScript)).assets
                .first { it.code == "custom_script_value" }
            assertEquals(
                "temp = value\nstatusText = temp > 80 ? \"高温\" : \"正常\"",
                (scriptSaved.content["html"] as Map<*, *>)["script"],
            )
            val badScript = content + ("html" to mapOf(
                "source" to "<div></div>", "parameters" to emptyList<Any?>(), "script" to "alert(1)"))
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_script_bad",
                    name = "坏脚本", kind = "SYMBOL", content = badScript))
            }
            val script = content + ("html" to mapOf(
                "source" to "<div><script>const s = '<iframe onclick=1>'; const ok = 1 < 2;</script></div>", "parameters" to emptyList<Any?>()))
            val inlineSaved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_inline",
                name = "内联脚本", kind = "SYMBOL", content = script)).assets.single { it.code == "custom_inline" }
            assertEquals(script["html"], inlineSaved.content["html"])
            val externalScript = content + ("html" to mapOf(
                "source" to "<div><script src=\"https://example.com/a.js\"></script></div>", "parameters" to emptyList<Any?>()))
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_external_script",
                    name = "外链脚本", kind = "SYMBOL", content = externalScript))
            }
            val external = content + ("html" to mapOf(
                "source" to "<div style=\"background:url(https://a/b.png)\"></div>", "parameters" to emptyList<Any?>()))
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_ext",
                    name = "外链", kind = "SYMBOL", content = external))
            }
            // 表单控件是静态外观：属性给定哪一帧就画哪一帧，落库不再拒绝。
            val controls = content + ("html" to mapOf(
                "source" to "<div><button>确定</button><input type=\"text\" value=\"42\">" +
                    "<select><option selected>自动</option></select><progress value=\"0.5\"></progress>" +
                    "<details open><summary>参数</summary>内容</details></div>",
                "parameters" to emptyList<Any?>()))
            val controlSaved = store.saveResource(ScadaResourceSave(expectedRevision = "0",
                code = "custom_controls", name = "控件图元", kind = "SYMBOL", content = controls)).assets
                .first { it.code == "custom_controls" }
            assertEquals(
                (controls["html"] as Map<*, *>)["source"],
                (controlSaved.content["html"] as Map<*, *>)["source"],
            )
            // 事件属性与内联文档才是真正的执行面：客户端清洗会静默丢弃，落库边界显式拒绝。
            val eventAttribute = content + ("html" to mapOf(
                "source" to "<button onclick=\"alert(1)\">点</button>", "parameters" to emptyList<Any?>()))
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_onclick",
                    name = "事件属性", kind = "SYMBOL", content = eventAttribute))
            }
            val srcdoc = content + ("html" to mapOf(
                "source" to "<iframe srcdoc=\"<b>x</b>\"></iframe>", "parameters" to emptyList<Any?>()))
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_srcdoc",
                    name = "内联文档", kind = "SYMBOL", content = srcdoc))
            }
            val both = content + ("template" to mapOf("source" to "<rect/>", "parameters" to emptyList<Any?>()))
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_both",
                    name = "并存", kind = "SYMBOL", content = both))
            }
        }
    }

    @Test
    fun `源码与路径不受 1 MiB 字符限制`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            // 矢量描摹出来的图标，一条路径几十万字符是常态：64 KiB 会误伤刚生成就能用的图元。
            val longPath = "M 0 0" + " L 1 1".repeat(40_000)
            assertTrue(longPath.length > 200_000)
            val partsContent = mapOf(
                "category" to "项目图库", "width" to 128, "height" to 128,
                "parts" to listOf(mapOf("id" to "outline", "d" to longPath,
                    "fill" to "none", "stroke" to "outline", "strokeWidth" to 2)),
                "ports" to emptyList<Any>(), "signals" to emptyList<Any>(),
            )
            val savedParts = store.saveResource(ScadaResourceSave(expectedRevision = "0",
                code = "custom_long_path", name = "长路径", kind = "SYMBOL", content = partsContent)).assets
                .single { it.code == "custom_long_path" }
            assertEquals(longPath.length, ((savedParts.content["parts"] as List<*>)[0] as Map<*, *>)["d"].toString().length)

            val longHtml = "<b>" + "x".repeat(2_400_000) + "</b>"
            val htmlContent = mapOf(
                "category" to "项目图库", "width" to 128, "height" to 128,
                "parts" to listOf(mapOf("id" to "html_frame", "d" to "M0 0H128V128H0Z",
                    "fill" to "none", "stroke" to "none", "strokeWidth" to 0)),
                "ports" to emptyList<Any>(), "signals" to emptyList<Any>(),
                "html" to mapOf("source" to longHtml, "parameters" to emptyList<Any?>()),
            )
            val savedHtml = store.saveResource(ScadaResourceSave(expectedRevision = "0",
                code = "custom_long_html", name = "长 HTML", kind = "SYMBOL", content = htmlContent)).assets
                .single { it.code == "custom_long_html" }
            assertEquals(longHtml, (savedHtml.content["html"] as Map<*, *>)["source"])

            val over = "M 0 0" + " L 1 1".repeat(200_000)
            assertTrue(over.length > 1024 * 1024)
            val longParts = partsContent + ("parts" to listOf(mapOf("id" to "outline", "d" to over,
                "fill" to "none", "stroke" to "outline", "strokeWidth" to 2)))
            val saved = store.saveResource(ScadaResourceSave(expectedRevision = "0",
                code = "custom_over_path", name = "超长路径", kind = "SYMBOL", content = longParts)).assets
                .single { it.code == "custom_over_path" }
            assertEquals(over, ((saved.content["parts"] as List<*>)[0] as Map<*, *>)["d"])
            for (format in listOf("svg", "template")) {
                val source = "<svg><path d=\"$over\"/></svg>"
                val content = partsContent + (format to mapOf("source" to source))
                val asset = store.saveResource(ScadaResourceSave(expectedRevision = "0",
                    code = "custom_over_$format", name = "长源码", kind = "SYMBOL", content = content)).assets
                    .single { it.code == "custom_over_$format" }
                assertEquals(source, (asset.content[format] as Map<*, *>)["source"])
            }
            val vueSource = "<template><b>{{ count }}</b></template>"
            val vue = htmlContent + ("html" to mapOf("source" to "<div id=\"symbol-vue-root\"></div><script>const tag='<body>{{name}}</body>'</script>",
                "vueSource" to vueSource, "parameters" to emptyList<Any?>()))
            val savedVue = store.saveResource(ScadaResourceSave(expectedRevision = "0",
                code = "custom_vue_source", name = "Vue", kind = "SYMBOL", content = vue)).assets.single { it.code == "custom_vue_source" }
            assertEquals(vueSource, (savedVue.content["html"] as Map<*, *>)["vueSource"])

        }
    }

    @Test
    fun `整段 HTML 文档按图元片段校验而不是拒绝 meta`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val content = mapOf(
                "category" to "项目图库", "width" to 128, "height" to 128,
                "parts" to listOf(mapOf("id" to "html_frame", "d" to "M0 0H128V128H0Z",
                    "fill" to "none", "stroke" to "none", "strokeWidth" to 0)),
                "ports" to emptyList<Any>(), "signals" to emptyList<Any>(),
                "html" to mapOf(
                    "source" to "<!doctype html><html><head><meta charset=\"utf-8\">" +
                        "<title>页面标题</title><style>body{margin:0}</style></head>" +
                        "<body><main><p>图元内容</p></main></body></html>",
                    "parameters" to emptyList<Any?>(),
                ),
            )
            val saved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_document",
                name = "整页粘贴", kind = "SYMBOL", content = content)).assets.single()
            assertEquals("custom_document", saved.code)

            val nestedScript = content + ("html" to mapOf(
                "source" to "<html><head><meta charset=\"utf-8\"></head><body>" +
                    "<div><script>alert(1)</script></div></body></html>",
                "parameters" to emptyList<Any?>()))
            val nestedSaved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_document_script",
                name = "整页脚本", kind = "SYMBOL", content = nestedScript)).assets.single { it.code == "custom_document_script" }
            assertEquals(nestedScript["html"], nestedSaved.content["html"])
        }
    }

    @Test
    fun `图表图元保存声明并与模板互斥`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val content = mapOf(
                "category" to "项目图表", "width" to 320, "height" to 180,
                "parts" to listOf(mapOf("id" to "chart_frame", "d" to "M0 0H320V180H0Z",
                    "fill" to "none", "stroke" to "none", "strokeWidth" to 0)),
                "ports" to emptyList<Any>(), "signals" to emptyList<Any>(),
                "chart" to mapOf(
                    "kind" to "LINE", "label" to "出水温度", "unit" to "℃", "decimals" to 1,
                    "data" to listOf(1, 3, 2, 5), "max" to 100,
                ),
            )
            val saved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_chart_line",
                name = "折线图元", kind = "SYMBOL", content = content)).assets.single { it.code == "custom_chart_line" }
            assertEquals("LINE", (saved.content["chart"] as Map<*, *>)["kind"])
            for (bad in listOf(
                mapOf("kind" to "SCATTER"),
                mapOf("kind" to "BAR", "decimals" to 9),
                mapOf("kind" to "PIE", "data" to List(241) { it }),
                mapOf("kind" to "RADAR", "extra" to 1),
            )) {
                assertFailsWith<ValidationException> {
                    store.saveResource(ScadaResourceSave(expectedRevision = store.state().revision,
                        code = "custom_chart_bad", name = "坏图表", kind = "SYMBOL", content = content + ("chart" to bad)))
                }
            }
            // 这一条要的正是「图表 + 模板」并存：外观四选一必须拒绝。
            val both = content + ("template" to mapOf("source" to "<rect/>", "parameters" to emptyList<Any?>()))
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = store.state().revision,
                    code = "custom_chart_both", name = "模板与图表并存", kind = "SYMBOL", content = both))
            }
        }
    }

    @Test
    fun `组件图元只保存组件键且不能再写其它配方`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val base = mapOf(
                "category" to "项目图库", "width" to 160, "height" to 72,
                "parts" to listOf(mapOf("id" to "frame", "d" to "M0 0H160V72H0Z",
                    "fill" to "none", "stroke" to "outline", "strokeWidth" to 0)),
                "ports" to emptyList<Any>(), "signals" to emptyList<Any>(),
            )
            val content = base + ("component" to mapOf("key" to "process-value-display"))
            val saved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_component",
                name = "过程仪表", kind = "SYMBOL", content = content)).assets.single { it.code == "custom_component" }
            // 资产只带组件键，不携带任何可执行源码。
            assertEquals(mapOf("key" to "process-value-display"), saved.content["component"])
            assertEquals(null, saved.content["html"])
            assertEquals(null, saved.content["template"])

            // 非法键、未支持字段、与其它配方并存都必须拒绝。
            for (bad in listOf(
                base + ("component" to mapOf("key" to "1bad")),
                base + ("component" to mapOf("key" to "has space")),
                base + ("component" to mapOf("key" to "ok", "src" to "<div/>")),
                base + mapOf("component" to mapOf("key" to "ok"),
                    "html" to mapOf("source" to "<div></div>", "parameters" to emptyList<Any?>())),
                base + mapOf("component" to mapOf("key" to "ok"),
                    "chart" to mapOf("kind" to "LINE")),
            )) {
                assertFailsWith<ValidationException> {
                    store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_component_bad",
                        name = "坏组件", kind = "SYMBOL", content = bad))
                }
            }
        }
    }

    @Test
    fun `画面图元的接口取值校验路径并与位号点位互斥`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "trend_api", name = "趋势接口",
                kind = "API", content = mapOf("method" to "GET", "url" to "https://example.test/trend")))
            fun screen(binding: Map<String, Any?>) = listOf(
                mapOf("id" to "screen_chart", "name" to "图表画面", "scadaDrawing" to mapOf(
                    "nodes" to emptyList<Any>(),
                    "shapes" to listOf(mapOf(
                        "id" to "trend", "kind" to "rectangle", "binding" to binding,
                        "width" to 100, "height" to 60,
                    )),
                )),
            )
            val binding = mapOf(
                "api" to mapOf("code" to "trend_api", "path" to "data.trend[0].value", "maxAgeMillis" to 30000),
                "unit" to "", "decimals" to 2, "maxAgeMillis" to 30000, "runningValue" to "", "alarmValue" to "",
            )
            val state = store.saveDrawings(ScadaDrawingSave(store.state().revision, screen(binding), emptyMap()))
            val saved = state.assets.single { it.kind == "SCREEN" && it.code == "screen_chart" }
            assertTrue(references(saved, state.assets.single { it.kind == "API" && it.code == "trend_api" }))
            assertFailsWith<BusinessException> {
                store.deleteResource(ScadaResourceDelete(
                    state.assets.single { it.kind == "API" }.id, state.assets.single { it.kind == "API" }.revision))
            }
            // 设备点位接口返回裸标量：`$` 表示整个响应体，必须能保存。
            val rootState = store.saveDrawings(ScadaDrawingSave(
                store.state().revision,
                screen(binding + ("api" to mapOf("code" to "trend_api", "path" to "$", "maxAgeMillis" to 30000))),
                emptyMap(),
            ))
            assertTrue(rootState.assets.any { it.kind == "SCREEN" })
            // 接口标识、字段路径、有效期、数据来源互斥各自都要拒绝。
            for (bad in listOf(
                binding + ("api" to mapOf("code" to "missing_api", "path" to "data", "maxAgeMillis" to 30000)),
                binding + ("api" to mapOf("code" to "trend_api", "path" to "data..value", "maxAgeMillis" to 30000)),
                binding + ("api" to mapOf("code" to "trend_api", "path" to "data.bad-path", "maxAgeMillis" to 30000)),
                binding + ("api" to mapOf("code" to "trend_api", "path" to "data", "maxAgeMillis" to 10)),
                binding + ("api" to mapOf("code" to "trend_api", "path" to "data", "maxAgeMillis" to 30000, "extra" to 1)),
                binding + ("variableId" to "1"),
            )) {
                assertFailsWith<ValidationException> {
                    store.saveDrawings(ScadaDrawingSave(store.state().revision, screen(bad), emptyMap()))
                }
            }
        }
    }

    @Test
    fun `接口取值可以用脚本遍历聚合而与字段路径二选一`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "rows_api", name = "列表接口",
                kind = "API", content = mapOf("method" to "GET", "url" to "https://example.test/rows")))
            fun screen(binding: Map<String, Any?>) = listOf(
                mapOf("id" to "screen_script", "name" to "脚本取值画面", "scadaDrawing" to mapOf(
                    "nodes" to emptyList<Any>(),
                    "shapes" to listOf(mapOf(
                        "id" to "total", "kind" to "rectangle", "binding" to binding,
                        "width" to 100, "height" to 60,
                    )),
                )),
            )
            val base = mapOf("unit" to "", "decimals" to 0, "maxAgeMillis" to 30000,
                "runningValue" to "", "alarmValue" to "")
            val script = "total = 0\nfor i = 0 to Count(rows) - 1\ntotal = total + rows[i].v\nnext"
            val binding = base + ("api" to mapOf("code" to "rows_api", "script" to script, "maxAgeMillis" to 30000))
            val state = store.saveDrawings(ScadaDrawingSave(store.state().revision, screen(binding), emptyMap()))
            val saved = state.assets.single { it.kind == "SCREEN" && it.code == "screen_script" }
            val api = ((saved.content["scadaDrawing"] as Map<*, *>)["shapes"] as List<*>)
                .map { (it as Map<*, *>)["binding"] as Map<*, *> }
                .single()["api"] as Map<*, *>
            assertEquals(script, api["script"])
            assertEquals(null, api["path"])

            // 路径与脚本都为空、脚本超长、以及保留其它未知字段都要拒绝。
            for (bad in listOf(
                base + ("api" to mapOf("code" to "rows_api", "maxAgeMillis" to 30000)),
                base + ("api" to mapOf("code" to "rows_api", "path" to " ", "script" to " \n", "maxAgeMillis" to 30000)),
                base + ("api" to mapOf("code" to "rows_api", "script" to "x".repeat(8193), "maxAgeMillis" to 30000)),
                base + ("api" to mapOf("code" to "rows_api", "script" to "a = 1", "maxAgeMillis" to 10)),
            )) {
                assertFailsWith<ValidationException> {
                    store.saveDrawings(ScadaDrawingSave(store.state().revision, screen(bad), emptyMap()))
                }
            }
        }
    }

    @Test
    fun `归档流程恢复原身份并保留编辑修订`(@TempDir directory: Path) {
        fixture(directory) { database, _, store ->
            val input = ScadaResourceSave(expectedRevision = "0", code = "process_flow", name = "工艺流程", kind = "FLOW",
                content = mapOf("version" to 1, "nodes" to emptyList<Any>(), "connections" to emptyList<Any>()))
            val original = store.saveResource(input).assets.single()
            store.deleteResource(ScadaResourceDelete(original.id, original.revision))
            assertEquals(0L, store.archived("SCRIPT", 1, 10).total)
            val archived = store.archived("FLOW", 1, 10).list.single()
            assertEquals(original.id, archived.id)
            val restored = store.restoreResource(ScadaResourceRestore(archived.id, archived.revision)).assets.single()
            assertEquals(original.id, restored.id)
            assertEquals("3", restored.revision)
            assertEquals(original.content, restored.content)
            assertEquals(0L, store.archived("FLOW", 1, 10).total)
            assertEquals(listOf("UPDATE", "DELETE", "CREATE"), store.changes(original.id, 1, 10).list.map { it.action })
            database.read { connection ->
                assertFalse(connection.rows("SELECT archived FROM iot_node WHERE source_type='iot_scada_asset' AND source_id=?",
                    original.id.toLong()) { it.getBoolean(1) }.single())
            }
        }
    }

    @Test
    fun `归档流程引用的脚本失效后拒绝恢复`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val script = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "calculate",
                name = "计算脚本", kind = "SCRIPT", content = mapOf("source" to "dim result\nresult = 1"))).assets.single()
            val flow = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "process_flow",
                name = "工艺流程", kind = "FLOW", content = mapOf("version" to 1,
                    "nodes" to listOf(mapOf("nodeId" to "script-1", "type" to "SCRIPT", "name" to "计算",
                        "config" to mapOf("scriptCode" to "calculate"))), "connections" to emptyList<Any>()))).assets.single { it.kind == "FLOW" }
            store.deleteResource(ScadaResourceDelete(flow.id, flow.revision))
            val archived = store.archived("FLOW", 1, 10).list.single()
            store.deleteResource(ScadaResourceDelete(script.id, script.revision))
            val before = store.state()
            assertFailsWith<ValidationException> {
                store.restoreResource(ScadaResourceRestore(archived.id, archived.revision))
            }
            assertEquals(before, store.state())
        }
    }

    @Test
    fun `归档脚本恢复原身份和源码且列表按类型隔离`(@TempDir directory: Path) {
        fixture(directory) { database, _, store ->
            val input = ScadaResourceSave(expectedRevision = "0", code = "processScript", name = "工艺脚本", kind = "SCRIPT",
                content = mapOf("source" to "dim result\nresult = 1 + 2"))
            val original = store.saveResource(input).assets.single()
            store.deleteResource(ScadaResourceDelete(original.id, original.revision))
            assertEquals(0L, store.archived("FUNCTION", 1, 10).total)
            val archived = store.archived("SCRIPT", 1, 10).list.single()
            val restored = store.restoreResource(ScadaResourceRestore(archived.id, archived.revision)).assets.single()
            assertEquals(original.id, restored.id)
            assertEquals(original.content, restored.content)
            assertEquals("3", restored.revision)
            assertEquals(0L, store.archived("SCRIPT", 1, 10).total)
            database.read { connection ->
                assertFalse(connection.rows("SELECT archived FROM iot_node WHERE source_type='iot_scada_asset' AND source_id=?",
                    original.id.toLong()) { it.getBoolean(1) }.single())
            }
        }
    }

    @Test
    fun `归档脚本标识被占用时不覆盖新脚本`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val input = ScadaResourceSave(expectedRevision = "0", code = "processScript", name = "旧脚本", kind = "SCRIPT",
                content = mapOf("source" to "dim result\nresult = 1"))
            val original = store.saveResource(input).assets.single()
            store.deleteResource(ScadaResourceDelete(original.id, original.revision))
            val archived = store.archived("SCRIPT", 1, 10).list.single()
            val replacement = store.saveResource(input.copy(name = "新脚本",
                content = mapOf("source" to "dim result\nresult = 2"))).assets.single()
            val before = store.state()
            assertFailsWith<BusinessException> {
                store.restoreResource(ScadaResourceRestore(archived.id, archived.revision))
            }
            assertEquals(before, store.state())
            assertEquals(replacement.id, store.state().assets.single().id)
        }
    }

    @Test
    fun `归档画面恢复原身份并补回导航但不改变当前启动画面`(@TempDir directory: Path) {
        fixture(directory) { database, _, store ->
            val first = mapOf("id" to "process", "name" to "工艺画面", "scadaDrawing" to mapOf("nodes" to emptyList<Any>()))
            val second = mapOf("id" to "overview", "name" to "总览画面", "scadaDrawing" to mapOf("nodes" to emptyList<Any>()))
            val layout = mapOf("start" to "overview", "navigation" to mapOf("items" to
                listOf(mapOf("view" to "process", "text" to "工艺画面"), mapOf("view" to "overview", "text" to "总览画面"))))
            val saved = store.saveDrawings(ScadaDrawingSave("0", listOf(first, second), layout))
            val original = saved.assets.single { it.code == "process" }
            val remaining = mapOf("start" to "overview", "navigation" to mapOf("items" to
                listOf(mapOf("view" to "overview", "text" to "总览画面"))))
            store.saveDrawings(ScadaDrawingSave(saved.revision, listOf(second), remaining))
            val archived = store.archived("SCREEN", 1, 10).list.single()
            assertEquals(original.id, archived.id)
            val restored = store.restoreResource(ScadaResourceRestore(archived.id, archived.revision))
            assertEquals(original.id, restored.assets.single { it.code == "process" }.id)
            assertEquals("overview", restored.layout["start"])
            val navigation = restored.layout["navigation"] as Map<*, *>
            assertTrue((navigation["items"] as List<*>).any { (it as Map<*, *>)["view"] == "process" })
            assertTrue((restored.layout["views"] as List<*>).any { (it as Map<*, *>)["id"] == "process" })
            database.read { connection ->
                assertFalse(connection.rows("SELECT archived FROM iot_node WHERE source_type='iot_scada_asset' AND source_id=?",
                    original.id.toLong()) { it.getBoolean(1) }.single())
            }
        }
    }

    @Test
    fun `归档画面的变量失效或标识占用时恢复整批拒绝`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val variable = store.saveResource(variable()).assets.single()
            val drawing = mapOf("id" to "process", "name" to "工艺画面", "scadaDrawing" to
                mapOf("nodes" to listOf(mapOf("binding" to mapOf("variableId" to variable.id)))))
            val saved = store.saveDrawings(ScadaDrawingSave("1", listOf(drawing), emptyMap()))
            val original = saved.assets.single { it.kind == "SCREEN" }
            store.saveDrawings(ScadaDrawingSave(saved.revision, emptyList(), emptyMap()))
            val archived = store.archived("SCREEN", 1, 10).list.single()
            assertEquals(original.id, archived.id)
            store.deleteResource(ScadaResourceDelete(variable.id, variable.revision))
            val before = store.state()
            assertFailsWith<ValidationException> { store.restoreResource(ScadaResourceRestore(archived.id, archived.revision)) }
            assertEquals(before, store.state())
            val replacement = drawing + ("scadaDrawing" to mapOf("nodes" to emptyList<Any>()))
            store.saveDrawings(ScadaDrawingSave(before.revision, listOf(replacement), emptyMap()))
            val occupied = store.state()
            assertFailsWith<BusinessException> { store.restoreResource(ScadaResourceRestore(archived.id, archived.revision)) }
            assertEquals(occupied, store.state())
        }
    }

    @Test
    fun `归档变量恢复原身份与图节点并保留历史`(@TempDir directory: Path) {
        fixture(directory) { database, _, store ->
            val original = store.saveResource(variable()).assets.single()
            store.deleteResource(ScadaResourceDelete(original.id, original.revision))
            val deleted = store.archived("VARIABLE", 1, 10).list.single()
            assertEquals(original.id, deleted.id)
            assertEquals("2", deleted.revision)
            val restored = store.restoreResource(ScadaResourceRestore(deleted.id, deleted.revision))
            assertEquals(original.id, restored.assets.single().id)
            assertEquals("3", restored.assets.single().revision)
            assertEquals(original.content, restored.assets.single().content)
            assertEquals(0L, store.archived("VARIABLE", 1, 10).total)
            assertEquals(listOf("UPDATE", "DELETE", "CREATE"), store.changes(original.id, 1, 10).list.map { it.action })
            database.read { connection ->
                val archived = connection.rows("SELECT archived FROM iot_node WHERE source_type='iot_scada_asset' AND source_id=?",
                    original.id.toLong()) { it.getBoolean(1) }.single()
                assertFalse(archived)
                // 项目维度退役后资产只挂租户，不再产生 PROJECT 关系边。
                val relation = connection.rows("""SELECT count(*) FROM iot_asset_relation
                    WHERE relation='PROJECT'""") { it.getInt(1) }.single()
                assertEquals(0, relation)
                val tenant = connection.rows("SELECT tenant_id FROM iot_node WHERE source_type='iot_scada_asset' AND source_id=?",
                    original.id.toLong()) { it.getLong(1) }.single()
                assertEquals(1L, tenant)
            }
        }
    }

    @Test
    fun `归档函数恢复参数与函数体且列表按类型隔离`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val input = ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "标定函数", kind = "FUNCTION",
                content = mapOf("params" to listOf("x"), "body" to "Scale = x * 2", "returns" to "number"))
            val original = store.saveResource(input).assets.single()
            store.deleteResource(ScadaResourceDelete(original.id, original.revision))
            assertEquals(0L, store.archived("VARIABLE", 1, 10).total)
            val archived = store.archived("FUNCTION", 1, 10).list.single()
            val restored = store.restoreResource(ScadaResourceRestore(archived.id, archived.revision)).assets.single()
            assertEquals(original.id, restored.id)
            assertEquals(original.content, restored.content)
            assertEquals("3", restored.revision)
        }
    }

    @Test
    fun `恢复冲突不修改归档资产或租户修订`(@TempDir directory: Path) {
        fixture(directory) { database, context, store ->
            val original = store.saveResource(variable()).assets.single()
            store.deleteResource(ScadaResourceDelete(original.id, original.revision))
            val deleted = store.archived("VARIABLE", 1, 10).list.single()
            assertFailsWith<BusinessException> { store.restoreResource(ScadaResourceRestore(deleted.id, "1")) }
            context.tenant = 2
            assertEquals(0L, store.archived("VARIABLE", 1, 10).total)
            assertFailsWith<NotFoundException> { store.restoreResource(ScadaResourceRestore(deleted.id, deleted.revision)) }
            context.tenant = 1
            val replacement = store.saveResource(variable()).assets.single()
            val before = store.state()
            assertFailsWith<BusinessException> { store.restoreResource(ScadaResourceRestore(deleted.id, deleted.revision)) }
            assertEquals(before, store.state())
            assertEquals(1L, store.archived("VARIABLE", 1, 10).total)
            store.deleteResource(ScadaResourceDelete(replacement.id, replacement.revision))

            database.transaction { connection ->
                val invalidDevice = database.mapper.writeValueAsString(
                    mapOf("type" to "number", "source" to "DEVICE", "deviceId" to "999", "key" to "power"),
                )
                connection.execute("UPDATE iot_scada_asset SET content=${connection.jsonParameter} WHERE id=?",
                    invalidDevice, original.id.toLong())
            }
            val unchanged = store.state()
            assertFailsWith<AuthorizationException> { store.restoreResource(ScadaResourceRestore(deleted.id, deleted.revision)) }
            assertEquals(unchanged, store.state())
            context.permissions = emptySet()
            assertFailsWith<AuthorizationException> { store.restoreResource(ScadaResourceRestore(deleted.id, deleted.revision)) }
        }
    }

    @Test
    fun `重复保存未变化的资产不增加租户修订或撤销运行租约`(@TempDir directory: Path) {
        fixture(directory) { database, _, store ->
            val created = store.saveResource(variable())
            val asset = created.assets.single()
            val drawing = mapOf("id" to "process", "name" to "工艺画面", "scadaDrawing" to mapOf("nodes" to emptyList<Any>()))
            val drawings = store.saveDrawings(ScadaDrawingSave(created.revision, listOf(drawing), mapOf("start" to "process")))
            database.transaction { connection ->
                connection.execute("UPDATE iot_scada_state SET run_token='active-run',lease_until=12345 WHERE tenant_id=1")
            }

            val unchangedResource = store.saveResource(variable().copy(id = asset.id, expectedRevision = asset.revision))
            assertEquals(drawings, unchangedResource)
            val unchangedDrawings = store.saveDrawings(ScadaDrawingSave(drawings.revision, listOf(drawing), drawings.layout))
            assertEquals(drawings, unchangedDrawings)
            assertEquals(2L, store.changes(null, 1, 10).total)
            database.read { connection ->
                val lease = connection.rows("SELECT run_token,lease_until FROM iot_scada_state WHERE tenant_id=1") {
                    it.getString("run_token") to it.getLong("lease_until")
                }.single()
                assertEquals("active-run" to 12345L, lease)
            }
        }
    }

    @Test
    fun `画面直接设备绑定只能使用当前租户设备且整批保存失败不落库`(@TempDir directory: Path) {
        fixture(directory) { database, _, store ->
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_device(id,name,node_type,tenant_id,create_time) VALUES(99,'本租户设备','DEVICE',1,CURRENT_TIMESTAMP),(88,'其他租户设备','DEVICE',2,CURRENT_TIMESTAMP)")
            }
            fun drawing(code: String, deviceId: String) = mapOf("id" to code, "name" to code,
                "scadaDrawing" to mapOf("nodes" to listOf(mapOf("id" to "point", "binding" to mapOf("deviceId" to deviceId, "key" to "power")))))
            val local = drawing("local", "99")
            val foreign = drawing("foreign", "88")
            val original = store.state()
            assertFailsWith<AuthorizationException> {
                store.saveDrawings(ScadaDrawingSave(original.revision, listOf(local, foreign), emptyMap()))
            }
            assertEquals(original, store.state())

            val saved = store.saveDrawings(ScadaDrawingSave(original.revision, listOf(local), emptyMap()))
            assertEquals("local", saved.assets.single().code)
            assertFailsWith<AuthorizationException> {
                store.saveDrawings(ScadaDrawingSave(saved.revision, listOf(foreign), emptyMap()))
            }
            assertEquals(saved, store.state())
        }
    }

    @Test
    fun `大屏引用的画面不能删除且保存失败不修改租户修订`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val screen = mapOf("id" to "process", "name" to "工艺画面", "scadaDrawing" to mapOf("nodes" to emptyList<Any>()))
            val saved = store.saveDrawings(ScadaDrawingSave("0", listOf(screen), emptyMap()))
            val dashboard = ScadaResourceSave(expectedRevision = "0", code = "overview", name = "总览", kind = "DASHBOARD",
                content = mapOf("version" to 1, "title" to "总览", "canvas" to mapOf("width" to 1920, "height" to 1080),
                    "widgets" to listOf(mapOf("id" to "screen", "type" to "SCREEN_REF", "rect" to listOf(0, 0, 400, 300),
                        "viewId" to "process"))))
            assertFailsWith<ValidationException> {
                store.saveResource(dashboard.copy(content = dashboard.content + ("widgets" to
                    listOf(mapOf("id" to "screen", "type" to "SCREEN_REF", "rect" to listOf(0, 0, 400, 300),
                        "viewId" to "missing")))))
            }
            assertEquals(saved, store.state())
            store.saveResource(dashboard)
            val before = store.state()
            val blocked = assertFailsWith<BusinessException> {
                store.saveDrawings(ScadaDrawingSave(before.revision, emptyList(), emptyMap()))
            }
            assertEquals(409, blocked.code)
            assertContains(blocked.message.orEmpty(), "总览")
            assertEquals(before, store.state())
            val renamed = screen + ("name" to "工艺画面新名称")
            val updated = store.saveDrawings(ScadaDrawingSave(before.revision, listOf(renamed), emptyMap()))
            assertEquals("工艺画面新名称", updated.assets.single { it.kind == "SCREEN" }.name)
            val current = updated.assets.single { it.kind == "DASHBOARD" }
            store.deleteResource(ScadaResourceDelete(current.id, current.revision))
            store.saveDrawings(ScadaDrawingSave(store.state().revision, emptyList(), emptyMap()))
            assertTrue(store.state().assets.isEmpty())
        }
    }

    @Test
    fun `画面及变量具有稳定身份并在重启后保留且并发更新只有一次成功`(@TempDir directory: Path) {
        fixture(directory) { database, context, store ->
            val variable = store.saveResource(variable()).assets.single()
            val view = mapOf("id" to "drawing-1", "name" to "泵站", "scadaDrawing" to mapOf("nodes" to listOf(mapOf("binding" to mapOf("variableId" to variable.id)))))
            val state = store.saveDrawings(ScadaDrawingSave("1", listOf(view), mapOf("start" to "drawing-1")))
            val screen = state.assets.single { it.kind == "SCREEN" }
            assertEquals(2, state.assets.size)
            assertEquals("2", state.revision)
            database.read { connection ->
                // 项目维度退役后，画面与变量只登记为租户内的资产节点，不再产生 PROJECT 关系边。
                val count = connection.rows("""SELECT count(*) FROM iot_node
                    WHERE source_type='iot_scada_asset' AND tenant_id=1 AND archived=false""") { it.getInt(1) }.single()
                assertEquals(2, count)
                assertEquals(0, connection.rows("SELECT count(*) FROM iot_asset_relation WHERE relation='PROJECT'") { it.getInt(1) }.single())
            }
            val executor = Executors.newFixedThreadPool(2)
            try {
                val input = variable().copy(id = variable.id, expectedRevision = "1", content = variable.content + ("value" to 42))
                val results = (1..2).map { executor.submit<Boolean> { runCatching { store.saveResource(input) }.isSuccess } }.map { it.get() }
                assertEquals(1, results.count { it })
            } finally {
                executor.shutdownNow()
            }
            val reloaded = ScadaAssetStore(database, context).state()
            assertEquals(screen.id, reloaded.assets.single { it.kind == "SCREEN" }.id)
            assertEquals(42, reloaded.assets.single { it.id == variable.id }.content["value"])
            assertFailsWith<BusinessException> { store.deleteResource(ScadaResourceDelete(variable.id, "2")) }
            store.saveDrawings(ScadaDrawingSave(reloaded.revision, emptyList(), emptyMap()))
            store.deleteResource(ScadaResourceDelete(variable.id, "2"))
            assertTrue(store.state().assets.isEmpty())
            val archived = database.read { connection -> connection.rows("SELECT archived FROM iot_node WHERE source_type='iot_scada_asset' AND source_id=?", screen.id.toLong()) { it.getBoolean(1) }.single() }
            assertTrue(archived)
        }
    }

    @Test
    fun `所有资产操作复用工程权限并隔离租户`(@TempDir directory: Path) {
        fixture(directory) { database, context, store ->
            val saved = store.saveResource(variable()).assets.single()
            context.tenant = 2
            assertTrue(store.state().assets.isEmpty())
            assertFailsWith<NotFoundException> { store.saveResource(variable().copy(id = saved.id, expectedRevision = "1")) }
            context.tenant = 1
            context.permissions = emptySet()
            assertEquals(saved.id, store.state().assets.single().id)
            assertFailsWith<AuthorizationException> { store.saveResource(variable()) }
            context.permissions = setOf("scada:engineering:access")
            assertEquals(saved.id, store.state().assets.single().id)
        }
    }

    @Test
    fun `函数引用和画面变量归属不能绕过且生成模型没有通用写入入口`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val fn = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "标定", kind = "FUNCTION", content = mapOf("params" to listOf("x"), "body" to "Scale = x * 2", "returns" to "number"))).assets.single()
            store.saveResource(variable().copy(code = "computed", content = mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "Scale(10)")))
            assertFailsWith<BusinessException> { store.deleteResource(ScadaResourceDelete(fn.id, "1")) }
            assertFailsWith<ValidationException> { store.saveResource(variable().copy(content = variable().content + ("value" to "bad"))) }
            val drawing = mapOf("id" to "view-1", "name" to "画面", "scadaDrawing" to mapOf("nodes" to listOf(mapOf("binding" to mapOf("variableId" to "999")))))
            assertFailsWith<ValidationException> { store.saveDrawings(ScadaDrawingSave("2", listOf(drawing), emptyMap())) }
            val route = runtimeMetadataSnapshot().routes.getValue("iotScadaAsset")
            assertTrue(route.enabledOperations.isEmpty())
            assertEquals("/iot/scada-asset", route.path)
        }
    }

    @Test
    fun `大屏引用租户变量并在删除前校验影响面`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val variable = store.saveResource(variable()).assets.single()
            val widget = mapOf(
                "id" to "w1", "type" to "SYMBOL", "symbol" to "vertical-tank", "rect" to listOf(0, 0, 200, 200),
                "binding" to mapOf("variableId" to variable.id),
            )
            val content: Map<String, Any?> = mapOf(
                "version" to 1, "title" to "运行总览",
                "canvas" to mapOf("width" to 1920, "height" to 1080, "grid" to 8),
                "widgets" to listOf(widget),
            )
            val input = ScadaResourceSave(expectedRevision = "0", code = "overview", name = "运行总览", kind = "DASHBOARD", content = content)
            val dashboard = store.saveResource(input).assets.single { it.kind == "DASHBOARD" }
            assertEquals(1, store.state().assets.count { it.kind == "DASHBOARD" })
            // 引用中的变量不能归档，错误信息必须指出使用方。
            val blocked = assertFailsWith<BusinessException> { store.deleteResource(ScadaResourceDelete(variable.id, "1")) }
            assertContains(blocked.message.orEmpty(), "运行总览")
            assertFailsWith<ValidationException> {
                store.saveResource(input.copy(code = "bad-ref", content = content + ("widgets" to listOf(widget + ("binding" to mapOf("variableId" to "999"))))))
            }
            assertFailsWith<ValidationException> { store.saveResource(input.copy(code = "bad-version", content = content + ("version" to 2))) }
            assertFailsWith<ValidationException> {
                store.saveResource(input.copy(code = "bad-canvas", content = content + ("canvas" to mapOf("width" to 10, "height" to 10))))
            }
            assertFailsWith<ValidationException> {
                store.saveResource(input.copy(code = "bad-type", content = content + ("widgets" to listOf(widget + ("type" to "SCRIPT")))))
            }
            assertFailsWith<ValidationException> {
                store.saveResource(input.copy(code = "bad-size", content = content + ("widgets" to listOf(widget + ("rect" to listOf(0, 0, 0, 200))))))
            }
            // 大屏与变量、函数分开计数，删除大屏后变量才可归档。
            assertEquals(2, store.state().assets.size)
            store.deleteResource(ScadaResourceDelete(dashboard.id, dashboard.revision))
            assertTrue(store.state().assets.none { it.kind == "DASHBOARD" })
            store.deleteResource(ScadaResourceDelete(variable.id, variable.revision))
            assertTrue(store.state().assets.isEmpty())
        }
    }

    @Test
    fun `真实 Controller 读取数值并返回修订冲突`(@TempDir directory: Path) {
        fixture(directory) { database, context, store ->
            val resource = store.saveResource(variable()).assets.single()
            val changeId = store.changes(resource.id, 1, 10).list.single().id
            testApplication {
                application {
                    configurePlatformWeb()
                    val evaluator = NodeScadaEvaluator(ScadaNodeSettings())
                    val telemetry = TelemetryQueries(database)
                    val reader = AssemblyReader(database, ModelDocumentStore(database))
                    val client = AssemblyTestClient()
                    val sessions = DeviceSessionRegistry(client)
                    val flows = ScadaFlowService(store, reader, sessions, evaluator, telemetry)
                    val actions = ScadaActionService(store, reader, sessions, flows)
                    val controller = IotScadaAssetController(
                        store,
                        ScadaRuntimeStore(database, store, context),
                        ScadaAssetPreview(store, telemetry, evaluator, ScadaApiVariableSampler()),
                        flows,
                        actions,
                        ScadaPageStore(database, context, store),
                    )
                    routing { controller.install(this) }
                }
                val state = client.get("/iot/scada-asset/state").bodyAsText()
                assertContains(state, "\"value\":10")
                val version = client.get("/iot/scada-asset/changes/$changeId?assetId=${resource.id}").bodyAsText()
                assertContains(version, "\"value\":10")
                val response = client.put("/iot/scada-asset/resource") {
                    contentType(ContentType.Application.Json)
                    setBody("""{"id":"${resource.id}","expectedRevision":"0","code":"temperature","name":"温度","kind":"VARIABLE","content":{"type":"number","source":"INTERNAL","value":20}}""")
                }
                assertContains(response.bodyAsText(), "409")
                assertEquals(10, store.state().assets.single().content["value"])
                val trial = client.post("/iot/scada-asset/preview") {
                    contentType(ContentType.Application.Json)
                    setBody("""{"resource":{"id":"${resource.id}","expectedRevision":"1","code":"temperature","name":"温度","kind":"VARIABLE","content":{"type":"number","source":"INTERNAL","value":25}},"arguments":[]}""")
                }
                assertContains(trial.bodyAsText(), "\"value\":25")
                assertContains(trial.bodyAsText(), "\"quality\":\"GOOD\"")
                assertEquals(10, store.state().assets.single().content["value"])
                val configured = client.put("/iot/scada-asset/runtime") {
                    contentType(ContentType.Application.Json)
                    setBody("""{"expectedRevision":"1","enabled":true,"intervalMillis":1000,"historyEnabled":true,"retentionDays":30}""")
                }
                assertContains(configured.bodyAsText(), "\"enabled\":true")
                assertContains(client.get("/iot/scada-asset/runtime").bodyAsText(), "WAITING")
                assertContains(client.get("/iot/scada-asset/history?assetId=${resource.id}&from=0&to=100&pageNo=1&pageSize=10").bodyAsText(), "\"total\":0")
                val action = client.post("/iot/scada-asset/actions") {
                    contentType(ContentType.Application.Json)
                    setBody("""{"type":"SET_VARIABLE","target":"temperature","value":42}""")
                }
                assertContains(action.bodyAsText(), "\"status\":\"COMPLETED\"")
                assertEquals(42, store.state().assets.single().content["value"])
                context.permissions = emptySet()
                val denied = client.post("/iot/scada-asset/actions") {
                    contentType(ContentType.Application.Json)
                    setBody("""{"type":"SET_VARIABLE","target":"temperature","value":84}""")
                }
                assertContains(denied.bodyAsText(), "\"code\":403")
                assertContains(denied.bodyAsText(), "需要工程权限")
                assertEquals(42, store.state().assets.single().content["value"])
                context.permissions = setOf("scada:engineering:access")
                val drawing = store.saveDrawings(ScadaDrawingSave(store.state().revision,
                    listOf(mapOf("id" to "published", "name" to "发布画面", "scadaDrawing" to mapOf("nodes" to emptyList<Any>()))), emptyMap()))
                val published = client.post("/iot/scada-asset/pages") {
                    contentType(ContentType.Application.Json)
                    setBody("""{"code":"example","name":"示例","screenCode":"published","expectedStateRevision":"${drawing.revision}","expectedRevision":"0"}""")
                }
                assertContains(published.bodyAsText(), "\"revision\":\"1\"")
                assertContains(client.get("/iot/scada-asset/pages/example/history").bodyAsText(), "\"screenCode\":\"published\"")
                val rolledBack = client.post("/iot/scada-asset/pages/example/rollback") {
                    contentType(ContentType.Application.Json)
                    setBody("""{"revision":"1","expectedRevision":"1"}""")
                }
                assertContains(rolledBack.bodyAsText(), "\"revision\":\"2\"")
                context.permissions = setOf("scada:page:example:view")
                assertContains(client.get("/iot/scada-asset/pages/example").bodyAsText(), "\"screenCode\":\"published\"")
                val resolved = client.get("/iot/scada-asset/pages/resolve?screen=published").bodyAsText()
                assertContains(resolved, "\"status\":\"RESOLVED\"")
                assertContains(resolved, "\"code\":\"example\"")
                assertFalse(resolved.contains("\"assets\""))
                assertContains(client.get("/iot/scada-asset/pages/resolve?screen=missing").bodyAsText(), "\"status\":\"UNAVAILABLE\"")
                val missingScreen = client.get("/iot/scada-asset/pages/resolve").bodyAsText()
                assertContains(missingScreen, "\"code\":400")
                assertContains(missingScreen, "目标图纸标识应为 1 到 160 个字符")
                assertContains(client.get("/iot/scada-asset/pages/other").bodyAsText(), "\"code\":403")
                assertContains(client.get("/iot/scada-asset/pages/example/history").bodyAsText(), "\"code\":403")
            }
        }
    }

    @Test
    fun `流程资产按租户保存校验并按有向无环图执行`(@TempDir directory: Path) {
        fixture(directory) { database, context, store ->
            // 合法流程：注入 -> 条件为真 -> 函数 -> 最终输出变量。
            val content: Map<String, Any?> = mapOf(
                "version" to 1,
                "nodes" to listOf(
                    mapOf("nodeId" to "inject-1", "type" to "INJECT", "name" to "注入", "config" to mapOf("variable" to "level", "value" to 80)),
                    mapOf("nodeId" to "condition-1", "type" to "CONDITION", "name" to "高液位", "config" to mapOf("expression" to "level > 60")),
                    mapOf("nodeId" to "function-1", "type" to "FUNCTION", "name" to "放大", "config" to mapOf("expression" to "level * 2", "output" to "doubled")),
                    mapOf("nodeId" to "out-1", "type" to "WS_OUT", "name" to "输出", "config" to mapOf("variable" to "doubled"))
                ),
                "connections" to listOf(
                    mapOf("connectionId" to "c1", "fromNodeId" to "inject-1", "fromPort" to "out", "toNodeId" to "condition-1", "toPort" to "in"),
                    mapOf("connectionId" to "c2", "fromNodeId" to "condition-1", "fromPort" to "true", "toNodeId" to "function-1", "toPort" to "in"),
                    mapOf("connectionId" to "c3", "fromNodeId" to "function-1", "fromPort" to "out", "toNodeId" to "out-1", "toPort" to "in")
                )
            )
            val saved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "level_flow", name = "液位流程", kind = "FLOW", content = content)).assets.single { it.kind == "FLOW" }
            assertEquals("FLOW", saved.kind)
            val updated = store.saveResource(ScadaResourceSave(id = saved.id, expectedRevision = saved.revision,
                code = saved.code, name = "液位监测流程", kind = "FLOW", content = content)).assets.single { it.kind == "FLOW" }
            assertEquals(saved.id, updated.id)
            assertEquals("2", updated.revision)
            assertEquals("液位监测流程", store.flow("level_flow").name)
            assertFailsWith<BusinessException> {
                store.saveResource(ScadaResourceSave(id = saved.id, expectedRevision = saved.revision,
                    code = saved.code, name = "过期编辑", kind = "FLOW", content = content))
            }

            // 列表与单项读取复用同一份资产。
            val summary = store.flows().single()
            assertEquals("level_flow", summary.code)
            assertEquals(4, summary.nodeCount)
            assertEquals("level_flow", store.flow("level_flow").code)

            // 悬空连线与环都在保存前被拒绝。
            val dangling: Map<String, Any?> = content + ("connections" to listOf(mapOf("connectionId" to "x", "fromNodeId" to "inject-1", "fromPort" to "out", "toNodeId" to "ghost", "toPort" to "in")))
            assertFailsWith<ValidationException> { store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "bad_flow", name = "坏流程", kind = "FLOW", content = dangling)) }
            val extra: List<Any> = listOf(mapOf("connectionId" to "c4", "fromNodeId" to "out-1", "fromPort" to "out", "toNodeId" to "inject-1", "toPort" to "in"))
            val cyclic = content + ("connections" to ((content.getValue("connections") as List<*>) + extra))
            assertFailsWith<ValidationException> { store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "cycle_flow", name = "环流程", kind = "FLOW", content = cyclic)) }

            // 设备节点缺少设备标识时拒绝保存。
            val missingDevice = mapOf("version" to 1, "connections" to emptyList<Any>(),
                "nodes" to listOf(mapOf("nodeId" to "read-1", "type" to "DEVICE_READ", "name" to "读取", "config" to mapOf("propertyKey" to "temperature"))))
            assertFailsWith<ValidationException> { store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "no_device", name = "缺设备", kind = "FLOW", content = missingDevice)) }
        }
    }

    @Test
    fun `流程解释器按白名单表达式执行且拒绝未知引用`() {
        assertEquals(true, ScadaFlowExpression.evaluateBoolean("level > 60", mapOf("level" to 80)))
        assertEquals(false, ScadaFlowExpression.evaluateBoolean("level > 60", mapOf("level" to 30)))
        assertEquals(160.0, ScadaFlowExpression.evaluate("level * 2", mapOf("level" to 80)))
        assertEquals(true, ScadaFlowExpression.evaluateBoolean("state == 'run' && level >= 1", mapOf("state" to "run", "level" to 2)))
        assertFailsWith<ValidationException> { ScadaFlowExpression.evaluate("missing + 1", emptyMap<String, Any?>()) }
        assertFailsWith<ValidationException> { ScadaFlowExpression.evaluate("level / 0", mapOf("level" to 1)) }
    }

    @Test
    fun `图元可组合颜色装饰接受十六进制并拒绝非法颜色`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            fun screen(id: String, nodeColor: String, shapeColor: String) = mapOf(
                "id" to id,
                "name" to id,
                "scadaDrawing" to mapOf(
                    "version" to 1,
                    "nodes" to listOf(mapOf("id" to "pump", "decoration" to mapOf("color" to nodeColor))),
                    "shapes" to listOf(mapOf(
                        "id" to "shape",
                        "kind" to "rectangle",
                        "decoration" to mapOf("color" to shapeColor),
                    )),
                ),
            )

            store.saveDrawings(ScadaDrawingSave(
                store.state().revision,
                listOf(screen("color_valid", "#aabbcc", "#123456")),
                emptyMap(),
            ))
            val saved = store.state().assets.single { it.code == "color_valid" }
            val drawing = saved.content.getValue("scadaDrawing") as Map<*, *>
            val node = (drawing["nodes"] as List<*>).single() as Map<*, *>
            val shape = (drawing["shapes"] as List<*>).single() as Map<*, *>
            assertEquals("#aabbcc", ((node["decoration"] as Map<*, *>)["color"]))
            assertEquals("#123456", ((shape["decoration"] as Map<*, *>)["color"]))

            for ((id, nodeColor, shapeColor) in listOf(
                Triple("color_bad_node", "red", "#123456"),
                Triple("color_bad_shape", "#aabbcc", "#fff"),
            )) {
                assertFailsWith<ValidationException> {
                    store.saveDrawings(ScadaDrawingSave(
                        store.state().revision,
                        listOf(screen(id, nodeColor, shapeColor)),
                        emptyMap(),
                    ))
                }
            }
        }
    }

    @Test
    fun `图元源码包原文和编译产物重开保留且跨租户共享修订`(@TempDir directory: Path) {
        val original = sourcePackageSymbol(validSourcePackage())
        fixture(directory) { _, context, store ->
            val saved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_package",
                name = "源码包", kind = "SYMBOL", content = original)).assets.single()
            context.tenant = 2
            assertEquals(saved.id, store.symbols().single().id)
            assertEquals(original, store.symbols().single().content)
            context.tenant = 1
            assertEquals(original, store.state().assets.single().content)
            val updated = store.saveResource(ScadaResourceSave(id = saved.id, expectedRevision = saved.revision,
                code = saved.code, name = "新名称", kind = "SYMBOL", content = original)).assets.single()
            val stale = assertFailsWith<BusinessException> {
                store.saveResource(ScadaResourceSave(id = saved.id, expectedRevision = saved.revision,
                    code = saved.code, name = "旧修订", kind = "SYMBOL", content = original))
            }
            assertEquals(409, stale.code)
            assertEquals(updated, store.state().assets.single())
        }
        // 关闭连接池后重新打开同一 SQLite 文件，不能只验证内存中返回值。
        fixture(directory) { _, _, store ->
            val restored = store.state().assets.single()
            assertEquals(original, restored.content)
            assertEquals("新名称", restored.name)
            assertEquals("2", restored.revision)
        }
    }

    @Test
    fun `非法图元源码包拒绝后已有资产和租户修订保持不变`(@TempDir directory: Path) {
        val valid = validSourcePackage()
        val oneFile = mapOf("path" to "Main.vue", "content" to "<template>温度</template>")
        val invalid = listOf<Any?>(
            null, "text", valid + ("unknown" to true), valid + ("version" to "1"),
            valid + ("version" to 2), valid + ("entry" to "missing.vue"),
            valid + ("entry" to "style.css"), valid + ("dependencies" to "vue"),
            valid + ("dependencies" to listOf("echarts")), valid + ("dependencies" to listOf("vue", "vue")),
            valid + ("dependencies" to listOf("vue", "https://example.com/a.js")),
            valid + ("dependencies" to listOf("vue", 1)), valid + ("files" to emptyList<Any>()),
            valid + ("files" to listOf(oneFile, oneFile)),
            valid + ("files" to listOf(oneFile + ("extra" to true))),
            valid + ("files" to listOf(oneFile + ("content" to 5))),
            valid + ("files" to "bad"), valid + ("files" to listOf("bad")),
            valid + ("files" to (listOf(oneFile) + (1..128).map { mapOf("path" to "File$it.vue", "content" to "") })),
            valid + ("files" to listOf(oneFile + ("content" to "温".repeat(43691)))),
            valid + ("files" to (listOf(oneFile) + (0..5).map { mapOf("path" to "File$it.vue", "content" to "x".repeat(128 * 1024)) })),
        ) + listOf("../Main.vue", "/Main.vue", "a//Main.vue", "a/./Main.vue", "a/../Main.vue",
            "a\\Main.vue", "a%2fMain.vue", "主.vue", "Main.html", "a".repeat(237) + ".vue").map { path ->
            valid + ("files" to listOf(oneFile + ("path" to path)))
        }
        fixture(directory) { _, _, store ->
            val saved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_package",
                name = "源码包", kind = "SYMBOL", content = sourcePackageSymbol(valid))).assets.single()
            val before = store.state()
            for (sourcePackage in invalid) {
                assertFailsWith<ValidationException>("必须拒绝非法源码包") {
                    store.saveResource(ScadaResourceSave(id = saved.id, expectedRevision = saved.revision,
                        code = saved.code, name = saved.name, kind = "SYMBOL", content = sourcePackageSymbol(sourcePackage)))
                }
                assertEquals(before, store.state())
            }
        }
    }

    @Test
    fun `图元源码包接受UTF8字节边界并支持一百二十八个文件`(@TempDir directory: Path) {
        val files = listOf(mapOf("path" to "Main.vue", "content" to "温".repeat(43690) + "ab")) +
            (1..5).map { mapOf("path" to "part$it.ts", "content" to "x".repeat(128 * 1024)) } +
            (6..127).map { mapOf("path" to "part$it.css", "content" to "") }
        val content = sourcePackageSymbol(validSourcePackage() + ("files" to files))
        fixture(directory) { _, _, store ->
            val saved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_boundary",
                name = "源码边界", kind = "SYMBOL", content = content)).assets.single()
            assertEquals(content, saved.content)
        }
        fixture(directory) { _, _, store ->
            assertEquals(content, store.symbols().single().content)
        }
    }

    private fun validSourcePackage(): Map<String, Any?> = mapOf(
        "version" to 1, "entry" to "Main.vue", "dependencies" to listOf("vue", "echarts"),
        "files" to listOf(
            mapOf("path" to "Main.vue", "content" to "<script setup>import './style.css'</script>\n<template>温度</template>"),
            mapOf("path" to "style.css", "content" to "div { color: red; }"),
            mapOf("path" to "nested/value.ts", "content" to "export const value: number = 42"),
            mapOf("path" to "helper.js", "content" to "export const label = '温度'"),
            mapOf("path" to "helper.mjs", "content" to "export default 1"),
        ),
    )

    private fun sourcePackageSymbol(sourcePackage: Any?): Map<String, Any?> = mapOf(
        "category" to "项目设备", "width" to 128, "height" to 128,
        "parts" to listOf(mapOf("id" to "frame", "d" to "M0 0H128V128H0Z",
            "fill" to "none", "stroke" to "none", "strokeWidth" to 0)),
        "ports" to emptyList<Any>(), "signals" to emptyList<Any>(),
        "html" to mapOf("source" to "<div>编译产物</div><script>const compiled = true;</script>",
            "vueSource" to "<template>旧资产兼容</template>", "sourcePackage" to sourcePackage),
    )

    @Test
    fun `复合图元真实版本快照跨租户与修订保存且拒绝伪造`(@TempDir directory: Path) {
        fixture(directory) { database, context, store ->
            val leafContent = compositionLeaf()
            val leaf = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_leaf", name = "叶子", kind = "SYMBOL", content = leafContent)).assets.single()
            val snapshot = leafContent + mapOf("code" to leaf.code, "name" to leaf.name, "assetVersion" to mapOf("id" to leaf.id, "revision" to 1))
            val composition = compositionContent(snapshot)
            val saved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_group", name = "组合", kind = "SYMBOL", content = composition)).assets.single { it.code == "custom_group" }
            assertEquals(composition["composition"], saved.content["composition"])
            store.saveResource(ScadaResourceSave(id = leaf.id, expectedRevision = leaf.revision, code = leaf.code, name = leaf.name, kind = "SYMBOL", content = leafContent + ("width" to 120)))
            // 原始修订来自 history，最新版本的几何改变不能改变固定实例。
            val groupSnapshot = composition + mapOf("code" to saved.code, "name" to saved.name, "assetVersion" to mapOf("id" to saved.id, "revision" to 1))
            val view = mapOf("id" to "fixed", "name" to "固定画面", "scadaDrawing" to mapOf("nodes" to listOf(mapOf("id" to "group", "symbol" to saved.code, "symbolSnapshot" to groupSnapshot))))
            store.saveDrawings(ScadaDrawingSave(store.state().revision, listOf(view), emptyMap()))
            assertEquals(groupSnapshot, ((store.state().assets.single { it.kind == "SCREEN" }.content["scadaDrawing"] as Map<*, *>)["nodes"] as List<*>).let { (it.single() as Map<*, *>)["symbolSnapshot"] })
            val before = store.state().revision
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_forged", name = "伪造", kind = "SYMBOL", content = compositionContent(snapshot + ("width" to 101))))
            }
            assertEquals(before, store.state().revision)
            for (invalidId in listOf("not_an_asset_id", "-1", "9223372036854775808")) {
                val invalidIdentity = snapshot + ("assetVersion" to mapOf("id" to invalidId, "revision" to 1))
                assertFailsWith<ValidationException> {
                    store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_invalid_id", name = "非法身份", kind = "SYMBOL", content = compositionContent(invalidIdentity)))
                }
                assertEquals(before, store.state().revision)
            }
            val originalTenant = context.tenant
            context.tenant = 2
            val shared = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_foreign", name = "跨租户", kind = "SYMBOL", content = composition))
            assertEquals(composition, shared.assets.single { it.code == "custom_foreign" }.content)
            context.tenant = originalTenant
            val reopened = ScadaAssetStore(database, context)
            assertEquals(saved.content, reopened.state().assets.single { it.id == saved.id }.content)
        }
    }

    @Test
    fun `复合图元拒绝包含环运行依赖及根版本并允许重复分支`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val builtin = compositionLeaf() + mapOf("code" to "pump", "name" to "泵")
            val content = compositionContent(builtin)
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_valid", name = "有效", kind = "SYMBOL", content = content))
            val scene = (content["composition"] as Map<*, *>)["scene"] as Map<*, *>
            val node = (scene["nodes"] as List<*>).single() as Map<*, *>
            val repeated = content + ("composition" to mapOf("version" to 1, "definitions" to listOf(builtin), "scene" to (scene + ("nodes" to listOf(node, node + ("id" to "second"))))))
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_repeated", name = "重复分支", kind = "SYMBOL", content = repeated))
            val invalid = listOf(
                content + ("assetVersion" to mapOf("id" to "fake", "revision" to 1)),
                compositionContent(builtin + ("code" to "custom_cycle")),
                content + ("composition" to mapOf("version" to 1, "definitions" to listOf(builtin), "scene" to (scene + ("nodes" to listOf(node + ("eventBindings" to emptyList<Any>())))))),
                content + ("html" to mapOf("source" to "<div>mix</div>")),
                compositionContent(builtin + ("code" to "fbd-constant")),
            )
            for ((index, candidate) in invalid.withIndex()) {
                assertFailsWith<ValidationException> {
                    store.saveResource(ScadaResourceSave(expectedRevision = "0", code = if (index == 1) "custom_cycle" else "custom_bad_$index", name = "非法", kind = "SYMBOL", content = candidate))
                }
            }
        }
    }

    @Test
    fun `公开端口映射在SQLite重开与画面连线往返保留且非法保存回滚`(@TempDir directory: Path) {
        fixture(directory) { database, context, store ->
            val port = mapOf("id" to "in", "x" to 10, "y" to 20, "medium" to "process", "direction" to "in")
            val leafContent = compositionLeaf() + ("ports" to listOf(port))
            val leaf = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_leaf", name = "叶子", kind = "SYMBOL", content = leafContent)).assets.single()
            val snapshot = leafContent + mapOf("code" to leaf.code, "name" to leaf.name, "assetVersion" to mapOf("id" to leaf.id, "revision" to 1))
            val base = compositionContent(snapshot)
            val composition = base["composition"] as Map<*, *>
            val mapping = mapOf("id" to "supply", "node" to "one", "port" to "in")
            val content = base + mapOf("ports" to listOf(port + ("id" to "supply")),
                "composition" to (composition + ("portMappings" to listOf(mapping))))
            val saved = store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_group", name = "组合", kind = "SYMBOL", content = content)).assets.single { it.code == "custom_group" }
            val fixed = content + mapOf("code" to saved.code, "name" to saved.name, "assetVersion" to mapOf("id" to saved.id, "revision" to 1))
            val nodes = listOf(
                mapOf("id" to "group", "symbol" to saved.code, "symbolSnapshot" to fixed),
                mapOf("id" to "target", "symbol" to leaf.code, "symbolSnapshot" to snapshot),
            )
            val line = mapOf("id" to "pipe", "from" to mapOf("node" to "group", "port" to "supply"),
                "to" to mapOf("node" to "target", "port" to "in"))
            val drawing = mapOf("nodes" to nodes, "connections" to listOf(line))
            store.saveDrawings(ScadaDrawingSave(store.state().revision, listOf(mapOf("id" to "ports", "name" to "接口画面", "scadaDrawing" to drawing)), emptyMap()))
            val reopened = ScadaAssetStore(database, context).state()
            assertEquals(content, reopened.assets.single { it.id == saved.id }.content)
            assertEquals(drawing, reopened.assets.single { it.kind == "SCREEN" }.content["scadaDrawing"])
            val before = reopened.revision
            val brokenMapping = mapping + ("node" to "missing")
            val brokenComposition = composition + ("portMappings" to listOf(brokenMapping))
            val broken = content + ("composition" to brokenComposition)
            assertFailsWith<ValidationException> {
                store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "custom_bad", name = "无效", kind = "SYMBOL", content = broken))
            }
            assertEquals(before, store.state().revision)
        }
    }

    private fun compositionLeaf(): Map<String, Any?> = mapOf(
        "category" to "process", "width" to 100, "height" to 100,
        "parts" to listOf(mapOf("id" to "body", "d" to "M0 0h100v100z", "fill" to "body", "stroke" to "outline", "strokeWidth" to 1)),
        "ports" to emptyList<Any>(), "signals" to emptyList<Any>(),
    )

    private fun compositionContent(definition: Map<String, Any?>): Map<String, Any?> = compositionLeaf() + mapOf(
        "width" to 320, "height" to 240,
        "composition" to mapOf("version" to 1, "definitions" to listOf(definition), "scene" to mapOf(
            "version" to 1, "width" to 320, "height" to 240,
            "nodes" to listOf(mapOf("id" to "one", "symbol" to definition["code"], "x" to 0, "y" to 0, "scale" to 1, "rotation" to 0, "state" to "idle", "label" to "")),
            "shapes" to emptyList<Any>(), "connections" to emptyList<Any>(),
        )),
    )

    private lateinit var source: com.zaxxer.hikari.HikariDataSource

    @Test
    fun `全局图元菜单独立授权且无租户可执行完整生命周期`(@TempDir directory: Path) {
        fixture(directory) { database, context, store ->
            val business = store.saveResource(variable()).assets.single()
            val menuContext = object : CallContextProvider {
                override val current get() = CallContext(context.current.principal, null)
                override suspend fun <T> withCallContext(principal: LoginPrincipal?, visitTenantId: Long?, block: suspend () -> T): T = block()
            }
            val global = ScadaAssetStore(database, menuContext)
            context.permissions = emptySet()
            assertFailsWith<AuthorizationException> { global.symbols() }
            assertFailsWith<AuthorizationException> { global.saveSymbol(ScadaResourceSave(expectedRevision = "0", code = "custom_shared", name = "共享", kind = "SYMBOL", content = compositionLeaf())) }
            context.permissions = setOf("scada:symbol:access")
            val saved = global.saveSymbol(ScadaResourceSave(expectedRevision = "0", code = "custom_shared", name = "共享", kind = "SYMBOL", content = compositionLeaf())).single()
            assertFailsWith<AuthorizationException> { global.state() }
            assertFailsWith<ValidationException> { global.saveSymbol(variable()) }
            assertFailsWith<AuthorizationException> { store.saveResource(variable()) }
            assertFailsWith<NotFoundException> { global.deleteResource(ScadaResourceDelete(business.id, business.revision), symbolsOnly = true) }
            val history = global.changes(saved.id, 1, 20, symbolsOnly = true)
            assertEquals(1L, history.total)
            assertEquals(saved.content, global.version(saved.id, history.list.single().id, symbolsOnly = true).content)
            assertEquals(0L, global.changes(business.id, 1, 20, symbolsOnly = true).total)
            val bundle = global.exportBundle(symbolsOnly = true)
            // 内置图元随迁移交付，不进工程包；这里应只剩手工创建的那一条 project 图元。
            assertEquals(listOf("SYMBOL"), bundle.assets.map { it.kind })
            assertEquals(listOf("custom_shared"), bundle.assets.map { it.code })
            assertTrue(global.planBundle(bundle, symbolsOnly = true).canImport)
            assertEquals(0, global.importBundle(bundle, symbolsOnly = true).created)
            global.deleteResource(ScadaResourceDelete(saved.id, saved.revision), symbolsOnly = true)
            assertTrue(global.symbols().none { it.code == "custom_shared" })
            val archived = global.archived("SYMBOL", 1, 20).list.single()
            global.restoreResource(ScadaResourceRestore(saved.id, archived.revision), symbolsOnly = true)
            assertEquals(saved.id, global.symbols().single { it.code == "custom_shared" }.id)
            context.tenant = 2
            assertEquals(saved.id, store.symbols().single { it.code == "custom_shared" }.id)
            assertTrue(store.state().assets.none { it.id == business.id })
        }
    }

    @Test
    fun `租户页面权限能读到全局图元但写入被拒且状态不投影图元写入口`(@TempDir directory: Path) {
        fixture(directory) { database, context, store ->
            val business = store.saveResource(variable()).assets.single()
            val menuContext = object : CallContextProvider {
                override val current get() = CallContext(context.current.principal, null)
                override suspend fun <T> withCallContext(principal: LoginPrincipal?, visitTenantId: Long?, block: suspend () -> T): T = block()
            }
            val global = ScadaAssetStore(database, menuContext)
            context.permissions = setOf("scada:symbol:access")
            val saved = global.saveSymbol(ScadaResourceSave(
                expectedRevision = "0", code = "custom_home_read", name = "首页只读图元", kind = "SYMBOL", content = compositionLeaf(),
            )).single { it.code == "custom_home_read" }

            context.permissions = setOf("scada:page:home_overview:view")
            assertFailsWith<AuthorizationException> { global.symbols() }
            assertFailsWith<AuthorizationException> {
                global.saveSymbol(ScadaResourceSave(
                    expectedRevision = "0", code = "custom_home_write", name = "不应写入", kind = "SYMBOL", content = compositionLeaf(),
                ))
            }
            assertFailsWith<AuthorizationException> {
                global.saveResource(ScadaResourceSave(
                    expectedRevision = "0", code = "custom_home_resource", name = "不应写入", kind = "SYMBOL", content = compositionLeaf(),
                ))
            }
            val bundle = ScadaBundle(
                format = "scada-bundle", version = 1, revision = "0", exportedAt = 0,
                assets = listOf(ScadaBundleAsset(saved.code, saved.name, saved.kind, saved.content)), layout = emptyMap(),
            )
            assertFailsWith<AuthorizationException> { global.exportBundle(symbolsOnly = true) }
            assertFailsWith<AuthorizationException> { global.planBundle(bundle, symbolsOnly = true) }
            assertFailsWith<AuthorizationException> { global.importBundle(bundle, symbolsOnly = true) }
            assertFailsWith<AuthorizationException> { global.changes(null, 1, 20, symbolsOnly = true) }
            assertFailsWith<AuthorizationException> { global.version(saved.id, "1", symbolsOnly = true) }
            assertFailsWith<AuthorizationException> {
                global.deleteResource(ScadaResourceDelete(saved.id, saved.revision), symbolsOnly = true)
            }
            assertFailsWith<AuthorizationException> { global.archived("SYMBOL", 1, 20) }
            assertFailsWith<AuthorizationException> {
                global.restoreResource(ScadaResourceRestore(saved.id, saved.revision), symbolsOnly = true)
            }

            // 图元定义已是数据库里的真实资产：图纸按 code 引用它们，查看者读不到就等于画面画不出来。
            // 所以 state() 对普通页面权限也投影内置图元，只有写路径（保存/删除/恢复/导入）被拦。
            val visible = store.state()
            assertEquals(business.id, visible.assets.single { it.kind == "VARIABLE" }.id)
            assertTrue(visible.assets.any { it.kind == "SYMBOL" && it.code == saved.code })
            assertFailsWith<AuthorizationException> {
                store.saveSymbol(ScadaResourceSave(
                    expectedRevision = "0", code = "custom_home_forbidden", name = "不应写入", kind = "SYMBOL", content = compositionLeaf(),
                ))
            }
        }
    }

    @Test
    fun `保存图元返回的目录与回表读取逐项一致`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            fun content(category: String) = mapOf(
                "category" to category, "width" to 64, "height" to 64,
                "parts" to listOf(mapOf("id" to "icon", "image" to "data:image/png;base64,iVBORw0KGgo=",
                    "x" to 0, "y" to 0, "width" to 64, "height" to 64)),
                "ports" to emptyList<Any>(), "signals" to emptyList<Any>(),
            )
            // 保存路径不再回表重读图元，返回的目录必须与回表结果逐项相同：标识、名称、修订与顺序。
            store.saveSymbol(ScadaResourceSave(expectedRevision = "0", code = "custom_beta",
                name = "B valve", kind = "SYMBOL", content = content("阀门")))
            store.saveSymbol(ScadaResourceSave(expectedRevision = "0", code = "custom_alpha",
                name = "A pump", kind = "SYMBOL", content = content("泵")))
            val created = store.saveSymbol(ScadaResourceSave(expectedRevision = "0", code = "custom_gamma",
                name = "C tank", kind = "SYMBOL", content = content("罐")))
            assertEquals(store.symbols(), created)
            assertEquals(listOf("A pump", "B valve", "C tank"), created.map { it.name })

            // 改名会在目录里换位置，新旧两条路径都必须落到同一个次序。
            val target = created.single { it.code == "custom_beta" }
            val updated = store.saveSymbol(ScadaResourceSave(id = target.id, expectedRevision = target.revision,
                code = target.code, name = "0 B valve", kind = "SYMBOL", content = content("阀门改")))
            assertEquals("2", updated.single { it.code == "custom_beta" }.revision)
            assertEquals(store.symbols(), updated)
            assertEquals(listOf("0 B valve", "A pump", "C tank"), updated.map { it.name })
        }
    }

    private fun fixture(directory: Path, test: (AssemblyDatabase, ScadaTestContext, ScadaAssetStore) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("assets.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            source = dataSource
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            test(database, context, ScadaAssetStore(database, context))
        }
    }

    private fun variable() = ScadaResourceSave(expectedRevision = "0", code = "temperature", name = "温度", kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 10))
}
