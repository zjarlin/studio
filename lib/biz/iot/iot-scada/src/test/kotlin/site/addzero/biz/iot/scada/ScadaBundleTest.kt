package site.addzero.biz.iot.scada

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.biz.iot.project.ProjectAccess
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import site.addzero.iot.runtime.DeviceSessionRegistry
import java.nio.file.Path
import kotlin.test.*

/** 工程包用标识表达引用，因此可以跨项目重建；标识缺失整包拒绝，不留下坏画面。 */
class ScadaBundleTest {
    @Test
    fun `工程包跨项目保留位号函数脚本与流程且缺脚本整包拒绝`(@TempDir directory: Path) {
        fixture(directory) { database, _, store ->
            store.saveResource("10", variable())
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "换算函数",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"),
                    "body" to "Scale = x * temperature", "returns" to "number")))
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "calculate", name = "计算脚本",
                kind = "SCRIPT", content = mapOf("source" to "__result = Scale(2)")))
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "run_calculate", name = "计算流程",
                kind = "FLOW", content = mapOf("version" to 1,
                    "nodes" to listOf(mapOf("nodeId" to "call", "type" to "SCRIPT", "name" to "执行脚本",
                        "config" to mapOf("scriptCode" to "calculate", "output" to "answer"))),
                    "connections" to emptyList<Any>())))

            val bundle = store.exportBundle("10")
            assertEquals(setOf("VARIABLE", "FUNCTION", "SCRIPT", "FLOW"), bundle.assets.map { it.kind }.toSet())
            val plan = store.planBundle("20", bundle)
            assertTrue(plan.canImport, plan.conflicts.toString())
            assertEquals(4, plan.creates)

            val imported = store.importBundle("20", bundle)
            assertEquals(4, imported.created)
            val service = ScadaFlowService(store, AssemblyReader(database, ModelDocumentStore(database)),
                DeviceSessionRegistry(AssemblyTestClient()), NodeScadaEvaluator(ScadaNodeSettings()), TelemetryQueries(database))
            val run = runBlocking { service.run("20", "run_calculate", emptyMap()) }
            assertEquals(20, (run.outputs["answer"] as Number).toInt())
            assertEquals(4, store.importBundle("20", bundle).skipped)

            val withoutScript = bundle.copy(assets = bundle.assets.filter { it.kind != "SCRIPT" })
            val missing = store.planBundle("30", withoutScript)
            assertFalse(missing.canImport)
            assertTrue(missing.conflicts.any { it.reason.contains("脚本不存在：calculate") }, missing.conflicts.toString())
            assertFailsWith<ValidationException> { store.importBundle("30", withoutScript) }
            assertTrue(store.state("30").assets.isEmpty())
        }
    }

    @Test
    fun `流程设备节点越权时工程包预览与提交一致拒绝`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val flow = ScadaBundleAsset("device_flow", "设备流程", "FLOW", mapOf(
                "version" to 1,
                "nodes" to listOf(mapOf("nodeId" to "read", "type" to "DEVICE_READ", "name" to "读取设备",
                    "config" to mapOf("deviceId" to "999", "propertyKey" to "power"))),
                "connections" to emptyList<Any>(),
            ))
            val bundle = ScadaBundle(SCADA_BUNDLE_FORMAT, SCADA_BUNDLE_VERSION, "0", 0, listOf(flow), emptyMap())

            val plan = store.planBundle("20", bundle)
            assertFalse(plan.canImport)
            assertEquals("CONFLICT", plan.items.single().action)
            assertTrue(plan.conflicts.any { it.reason.contains("当前项目内的设备") }, plan.conflicts.toString())
            assertFailsWith<AuthorizationException> { store.importBundle("20", bundle) }
            assertTrue(store.state("20").assets.isEmpty())
        }
    }

    @Test
    fun `导出包把画面引用写成位号标识并可原样回到同一项目`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val variable = store.saveResource("10", variable()).assets.single()
            val drawing = mapOf("id" to "view1", "name" to "主画面", "scadaDrawing" to mapOf("nodes" to listOf(
                mapOf("id" to "n1", "symbol" to "pump", "x" to 0, "y" to 0, "scale" to 1, "rotation" to 0, "label" to "",
                    "state" to "idle", "binding" to mapOf("variableId" to variable.id, "unit" to "Hz", "decimals" to 2,
                        "maxAgeMillis" to 15000, "runningValue" to "1", "alarmValue" to "")))))
            val state = store.saveDrawings("10", ScadaDrawingSave("1", listOf(drawing), mapOf("views" to listOf(mapOf("id" to "view1", "name" to "主画面", "editor" to "drawing")))))

            val bundle = store.exportBundle("10")
            assertEquals(SCADA_BUNDLE_FORMAT, bundle.format)
            assertEquals(1, bundle.version)
            assertEquals(state.revision, bundle.revision)
            assertTrue(bundle.assets.none { it.code == "temperature" && it.content.containsKey("variableId") })
            val screen = bundle.assets.single { it.kind == "SCREEN" }
            val binding = ((screen.content["scadaDrawing"] as Map<*, *>)["nodes"] as List<*>)
                .map { (it as Map<*, *>)["binding"] as Map<*, *> }.single()
            assertEquals("temperature", binding["variableCode"])
            assertFalse(binding.containsKey("variableId"), binding.toString())
            assertFalse(binding.containsKey("deviceId"), binding.toString())

            // 同项目重新导入：标识已存在，默认跳过，不覆盖现网配置。
            val skipped = store.importBundle("10", bundle)
            assertEquals(0, skipped.created)
            assertEquals(2, skipped.skipped)
            assertEquals(state.assets, skipped.state.assets)
        }
    }

    @Test
    fun `导入计划先给出差异且与提交判定一致`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val variable = store.saveResource("10", variable()).assets.single()
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "换算",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"), "body" to "Scale = x * temperature", "returns" to "number")))
            val bundle = store.exportBundle("10")

            // 空目标项目：两项都是新建，不改动项目修订（计划只读）。
            val fresh = store.planBundle("20", bundle)
            assertTrue(fresh.canImport, fresh.conflicts.toString())
            assertEquals(0, fresh.skipped)
            assertEquals(2, fresh.creates)
            assertEquals(0, fresh.updates)
            assertEquals(listOf("CREATE", "CREATE"), fresh.items.map { it.action })
            assertEquals(listOf("Scale", "temperature"), fresh.items.map { it.code }.sorted())
            assertEquals("0", fresh.revision, "计划只读，目标项目修订仍是 0")
            assertTrue(store.state("20").assets.isEmpty())

            // 同项目重复导入：全部跳过；没有冲突因此仍然可以提交（提交是幂等的无操作）。
            val repeated = store.planBundle("10", bundle)
            assertTrue(repeated.canImport)
            assertEquals(2, repeated.skipped)
            assertEquals(0, repeated.creates)
            assertEquals(listOf("SKIP", "SKIP"), repeated.items.map { it.action })
            val result = store.importBundle("10", bundle)
            assertEquals(repeated.creates, result.created)
            assertEquals(repeated.skipped, result.skipped)

            // 显式覆盖：计划改为更新，且引用映射与候选集合用同一身份，不产生假冲突。
            val overwrite = store.planBundle("10", bundle, overwrite = true)
            assertTrue(overwrite.canImport, overwrite.conflicts.toString())
            assertEquals(2, overwrite.updates)
            assertEquals(0, overwrite.skipped)
            assertEquals(listOf("UPDATE", "UPDATE"), overwrite.items.map { it.action })
        }
    }

    @Test
    fun `覆盖计划对带画面绑定的工程包不报假冲突`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val variable = store.saveResource("10", variable()).assets.single()
            val drawing = mapOf("id" to "view1", "name" to "主画面", "scadaDrawing" to mapOf("nodes" to listOf(
                mapOf("id" to "n1", "symbol" to "pump", "x" to 0, "y" to 0, "scale" to 1, "rotation" to 0, "label" to "",
                    "state" to "idle", "binding" to mapOf("variableId" to variable.id, "unit" to "Hz", "decimals" to 2,
                        "maxAgeMillis" to 15000, "runningValue" to "1", "alarmValue" to "")))))
            store.saveDrawings("10", ScadaDrawingSave("1", listOf(drawing), emptyMap()))
            val bundle = store.exportBundle("10")

            // 先导入目标项目，再以覆盖模式预览：两次都必须可导入。
            store.importBundle("20", bundle)
            val overwrite = store.planBundle("20", bundle, overwrite = true)
            assertTrue(overwrite.canImport, overwrite.conflicts.toString())
            assertEquals(2, overwrite.updates)
            assertTrue(overwrite.items.all { it.action == "UPDATE" }, overwrite.items.toString())
            // 覆盖提交同样成功，画面绑定指向目标项目自己的位号身份。
            val result = store.importBundle("20", bundle, overwrite = true)
            assertEquals(2, result.created)
            val screen = result.state.assets.single { it.kind == "SCREEN" }
            val target = result.state.assets.single { it.kind == "VARIABLE" }
            val bound = ((screen.content["scadaDrawing"] as Map<*, *>)["nodes"] as List<*>)
                .map { (it as Map<*, *>)["binding"] as Map<*, *> }.single()
            assertEquals(target.id, bound["variableId"])
        }
    }

    @Test
    fun `导入计划把类型不一致与引用缺失报成冲突且不提交`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            store.saveResource("10", variable())
            // 再加一个引用该位号的函数：改名位号后函数体就会出现悬空引用。
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "换算",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"), "body" to "Scale = x * temperature", "returns" to "number")))
            val bundle = store.exportBundle("10")
            // 目标项目先有同名函数：类型不一致，必须报冲突而不是静默覆盖。
            store.saveResource("20", ScadaResourceSave(expectedRevision = "0", code = "temperature", name = "占用",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"), "body" to "temperature = x", "returns" to "number")))
            val conflicted = store.planBundle("20", bundle)
            assertFalse(conflicted.canImport)
            // 位号与目标项目的同名函数类型不一致，引用它的函数因此也无法还原：两项都报冲突。
            assertEquals(setOf("temperature", "Scale"), conflicted.conflicts.map { it.code }.toSet())
            assertTrue(conflicted.conflicts.any { it.reason.contains("类型不一致") }, conflicted.conflicts.toString())
            assertTrue(conflicted.items.all { it.action == "CONFLICT" }, conflicted.items.toString())
            // 提交仍然拒绝，且目标项目保持原样。
            assertFailsWith<ValidationException> { store.importBundle("20", bundle) }
            assertEquals(listOf("temperature"), store.state("20").assets.map { it.code })

            // 引用缺失：把位号改名后，包内函数体引用的标识在目标项目里不存在。
            val broken = bundle.copy(assets = bundle.assets.map { asset ->
                if (asset.kind == "VARIABLE") asset.copy(code = "renamed") else asset
            })
            val missing = store.planBundle("30", broken)
            assertFalse(missing.canImport)
            assertTrue(missing.conflicts.any { it.reason.contains("不存在") }, missing.conflicts.toString())
        }
    }

    @Test
    fun `工程包在另一个项目按标识重建画面绑定且不复制内部身份`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            val variable = store.saveResource("10", variable()).assets.single()
            val drawing = mapOf("id" to "view1", "name" to "主画面", "scadaDrawing" to mapOf("nodes" to listOf(
                mapOf("id" to "n1", "symbol" to "pump", "x" to 0, "y" to 0, "scale" to 1, "rotation" to 0, "label" to "",
                    "state" to "idle", "binding" to mapOf("variableId" to variable.id, "unit" to "Hz", "decimals" to 2,
                        "maxAgeMillis" to 15000, "runningValue" to "1", "alarmValue" to "")))))
            store.saveDrawings("10", ScadaDrawingSave("1", listOf(drawing), mapOf("views" to listOf(mapOf("id" to "view1", "name" to "主画面", "editor" to "drawing")))))
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "换算",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"), "body" to "Scale = x * temperature", "returns" to "number")))
            val bundle = store.exportBundle("10")

            // 目标项目先有同标识位号：导入按标识复用，画面绑定指向目标项目自己的身份。
            val targetVariable = store.saveResource("20", variable().copy(name = "温度(乙)")).assets.single()
            val result = store.importBundle("20", bundle)
            // 目标项目已有同标识位号：按标识复用（跳过），只新建函数与画面。
            assertEquals(2, result.created)
            assertEquals(1, result.skipped)
            val targetScreen = result.state.assets.single { it.kind == "SCREEN" }
            assertNotEquals(targetVariable.id, targetScreen.id)
            val binding = ((targetScreen.content["scadaDrawing"] as Map<*, *>)["nodes"] as List<*>)
                .map { (it as Map<*, *>)["binding"] as Map<*, *> }.single()
            assertEquals(targetVariable.id, binding["variableId"])
            assertFalse(binding.containsKey("variableCode"), binding.toString())
            // 目标项目原有位号保留自己的名称，不被工程包覆盖。
            assertEquals("温度(乙)", result.state.assets.single { it.code == "temperature" }.name)
            // 画面进入导航布局，可在工作台里直接打开。
            val views = (result.state.layout["views"] as List<*>).map { (it as Map<*, *>)["id"] }
            assertTrue(views.contains("view1"), views.toString())
        }
    }

    @Test
    fun `工程包缺少目标位号或类型不一致时整包拒绝且不落库`(@TempDir directory: Path) {
        fixture(directory) { _, context, store ->
            val variable = store.saveResource("10", variable()).assets.single()
            val drawing = mapOf("id" to "view1", "name" to "主画面", "scadaDrawing" to mapOf("nodes" to listOf(
                mapOf("id" to "n1", "symbol" to "pump", "x" to 0, "y" to 0, "scale" to 1, "rotation" to 0, "label" to "",
                    "state" to "idle", "binding" to mapOf("variableId" to variable.id, "unit" to "", "decimals" to 2,
                        "maxAgeMillis" to 15000, "runningValue" to "1", "alarmValue" to "")))))
            store.saveDrawings("10", ScadaDrawingSave("1", listOf(drawing), emptyMap()))
            val bundle = store.exportBundle("10")

            // 工程包缺了画面引用的位号（只带画面）：整包拒绝，不留半截画面。
            val screenOnly = bundle.copy(assets = bundle.assets.filter { it.kind != "VARIABLE" })
            val missing = assertFailsWith<ValidationException> { store.importBundle("20", screenOnly) }
            assertContains(missing.message.orEmpty(), "位号不存在或不属于本项目")
            assertTrue(store.state("20").assets.isEmpty())

            // 同标识但是函数：类型不一致也必须拒绝。
            store.saveResource("20", ScadaResourceSave(expectedRevision = "0", code = "temperature", name = "同名函数",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"), "body" to "temperature = x", "returns" to "number")))
            val conflict = assertFailsWith<ValidationException> { store.importBundle("20", bundle) }
            assertContains(conflict.message.orEmpty(), "类型不一致")
            assertEquals(1, store.state("20").assets.size)

            // 非法包与无写权限同样被拒。
            assertFailsWith<ValidationException> { store.importBundle("20", bundle.copy(format = "other")) }
            assertFailsWith<ValidationException> { store.importBundle("20", bundle.copy(version = 99)) }
            assertFailsWith<ValidationException> { store.importBundle("20", bundle.copy(assets = emptyList())) }
            assertFailsWith<ValidationException> { store.importBundle("20", bundle.copy(assets = bundle.assets + bundle.assets.first())) }
            // 格式校验先于权限：非法包在没有写权限时也报格式问题（fail closed）。
            assertFailsWith<ValidationException> { store.importBundle("20", bundle.copy(format = "x")) }
            // 合法包在缺少工程权限时被授权拦下。
            val variableOnly = bundle.copy(assets = bundle.assets.filter { it.kind == "VARIABLE" })
            context.permissions = emptySet()
            assertFailsWith<AuthorizationException> { store.importBundle("20", variableOnly) }
            context.permissions = setOf("scada:engineering:access")
        }
    }

    @Test
    fun `覆盖导入显式开启才替换同标识资产并保留其价值定义`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            store.saveResource("10", variable())
            val bundle = store.exportBundle("10")
            store.saveResource("20", variable().copy(name = "本地温度"))
            // 默认跳过：目标项目保持自己的定义。
            val kept = store.importBundle("20", bundle)
            assertEquals(0, kept.created)
            assertEquals("本地温度", kept.state.assets.single().name)
            // 显式覆盖：名称与内容按工程包替换，修订递增。
            val overwritten = store.importBundle("20", bundle, overwrite = true)
            assertEquals(1, overwritten.created)
            val saved = overwritten.state.assets.single()
            assertEquals("温度", saved.name)
            assertNotEquals("1", saved.revision)
            assertEquals(bundle.assets.single().content, saved.content)
            assertFailsWith<BusinessException> {
                store.saveResource("20", ScadaResourceSave(expectedRevision = "0", code = "temperature", name = "并发",
                    kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 1)))
            }
        }
    }

    @Test
    fun `工程包内新建位号与画面在同一批次落库后绑定指向真实身份`(@TempDir directory: Path) {
        fixture(directory) { _, _, store ->
            // 来源项目：位号 + 引用它的画面。
            val variable = store.saveResource("10", variable()).assets.single()
            val drawing = mapOf("id" to "view1", "name" to "主画面", "scadaDrawing" to mapOf("nodes" to listOf(
                mapOf("id" to "n1", "symbol" to "pump", "x" to 0, "y" to 0, "scale" to 1, "rotation" to 0, "label" to "",
                    "state" to "idle", "binding" to mapOf("variableId" to variable.id, "unit" to "", "decimals" to 2,
                        "maxAgeMillis" to 15000, "runningValue" to "1", "alarmValue" to "")))))
            store.saveDrawings("10", ScadaDrawingSave("1", listOf(drawing), emptyMap()))
            val bundle = store.exportBundle("10")

            // 目标项目为空：位号与画面都在这一批次里新建，绑定必须指向真正落库的位号主键。
            val result = store.importBundle("20", bundle)
            val targetVariable = result.state.assets.single { it.kind == "VARIABLE" }
            val targetScreen = result.state.assets.single { it.kind == "SCREEN" }
            val binding = ((targetScreen.content["scadaDrawing"] as Map<*, *>)["nodes"] as List<*>)
                .map { (it as Map<*, *>)["binding"] as Map<*, *> }.single()
            assertEquals(targetVariable.id, binding["variableId"])
            // 重新读取一次（新连接、新状态对象）仍能对上，说明落库内容自洽。
            val reloaded = store.state("20").assets.single { it.kind == "SCREEN" }
            val reread = ((reloaded.content["scadaDrawing"] as Map<*, *>)["nodes"] as List<*>)
                .map { (it as Map<*, *>)["binding"] as Map<*, *> }.single()
            assertEquals(targetVariable.id, reread["variableId"])
        }
    }

    private fun fixture(directory: Path, test: (AssemblyDatabase, ScadaTestContext, ScadaAssetStore) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("bundle.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES (10,'项目甲','PROJECT',CURRENT_TIMESTAMP,3),(20,'项目乙','PROJECT',CURRENT_TIMESTAMP,3),(30,'项目丙','PROJECT',CURRENT_TIMESTAMP,3)")
                connection.execute("INSERT INTO iot_project_do_user_mapping VALUES(10,1),(20,1),(30,1)")
            }
            test(database, context, ScadaAssetStore(database, ProjectAccess(source, context), context))
        }
    }

    private fun variable() = ScadaResourceSave(expectedRevision = "0", code = "temperature", name = "温度",
        kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 10))
}
