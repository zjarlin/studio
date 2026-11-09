package site.addzero.biz.iot.scada

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.biz.iot.project.ProjectAccess
import site.addzero.platform.core.*
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import site.addzero.iot.runtime.DeviceSessionRegistry
import java.nio.file.Path
import kotlin.test.*

class ScadaAssetImportTest {
    private val evaluator = NodeScadaEvaluator(ScadaNodeSettings())

    @Test
    fun `项目间引入大屏重建变量身份和画面依赖且映射直接设备绑定`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, _, store, imports ->
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_device(id,name,node_type,project_id,create_time) VALUES(99,'来源设备','DEVICE',10,CURRENT_TIMESTAMP),(88,'目标设备','DEVICE',20,CURRENT_TIMESTAMP)")
            }
            val variable = store.saveResource("10", variable("temperature", 10)).assets.single()
            store.saveDrawings("10", ScadaDrawingSave("1", listOf(screen(variable.id)), emptyMap()))
            val dashboard = ScadaResourceSave(expectedRevision = "0", code = "overview", name = "运行总览",
                kind = "DASHBOARD", content = mapOf("version" to 1, "title" to "运行总览",
                    "canvas" to mapOf("width" to 1920, "height" to 1080),
                    "widgets" to listOf(
                        mapOf("id" to "symbol", "type" to "SYMBOL", "rect" to listOf(0, 0, 200, 200),
                            "symbol" to "pump", "binding" to mapOf("variableId" to variable.id)),
                        mapOf("id" to "chart", "type" to "CHART", "rect" to listOf(220, 0, 300, 200),
                            "chart" to "LINE", "sources" to listOf(mapOf("variableId" to variable.id))),
                        mapOf("id" to "screen", "type" to "SCREEN_REF", "rect" to listOf(0, 220, 300, 200),
                            "viewId" to "screen"),
                        mapOf("id" to "device", "type" to "METRIC", "rect" to listOf(320, 220, 200, 120),
                            "binding" to mapOf("deviceId" to "99", "key" to "power")),
                    )))
            store.saveResource("10", dashboard)
            val source = store.state("10")

            val input = ScadaImportInput("10", listOf("dashboards"))
            val missing = imports.preview("20", input)
            assertFalse(missing.canImport)
            assertEquals(1, missing.bindings.size)
            val mapped = input.copy(bindings = listOf(ScadaImportBinding("99", "power", "88", "sensor.power")))
            val plan = imports.preview("20", mapped)
            assertTrue(plan.canImport, plan.conflicts.toString())
            assertEquals(1, plan.accepted["dashboards"])
            assertEquals(1, plan.accepted["views"])
            assertEquals(1, plan.accepted["variables"])
            val result = imports.apply("20", mapped.copy(expectedRevision = plan.targetRevision, sourceRevision = plan.sourceRevision))
            assertEquals(3, result.state.assets.size)
            val targetVariable = result.state.assets.single { it.kind == "VARIABLE" }
            assertNotEquals(variable.id, targetVariable.id)
            val targetDashboard = result.state.assets.single { it.kind == "DASHBOARD" }
            val widgets = targetDashboard.content["widgets"] as List<*>
            val bindings = widgets.map { (it as Map<*, *>)["binding"] as? Map<*, *> }
            assertEquals(targetVariable.id, bindings[0]?.get("variableId"))
            val sources = (widgets[1] as Map<*, *>)["sources"] as List<*>
            assertEquals(targetVariable.id, (sources.single() as Map<*, *>)["variableId"])
            assertEquals("screen", (widgets[2] as Map<*, *>)["viewId"])
            assertEquals("88", bindings[3]?.get("deviceId"))
            assertEquals("sensor.power", bindings[3]?.get("key"))
            val screenBinding = (((result.state.assets.single { it.kind == "SCREEN" }.content["scadaDrawing"] as Map<*, *>)["nodes"] as List<*>).single() as Map<*, *>)["binding"] as Map<*, *>
            assertEquals(targetVariable.id, screenBinding["variableId"])
            assertEquals(source, store.state("10"))
        }
    }

    @Test
    fun `项目间引入流程自动携带脚本函数位号并映射设备节点`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, _, store, imports ->
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_device(id,name,node_type,project_id,create_time) VALUES(99,'来源设备','DEVICE',10,CURRENT_TIMESTAMP),(88,'目标设备','DEVICE',20,CURRENT_TIMESTAMP)")
            }
            store.saveResource("10", variable("temperature", 10))
            store.saveResource("10", function("Scale = x * temperature"))
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "calculate", name = "计算脚本",
                kind = "SCRIPT", content = mapOf("source" to "__result = Scale(2)")))
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "run_calculate", name = "计算流程",
                kind = "FLOW", content = mapOf("version" to 1, "nodes" to listOf(
                    mapOf("nodeId" to "script", "type" to "SCRIPT", "name" to "执行脚本",
                        "config" to mapOf("scriptCode" to "calculate", "output" to "answer"))),
                    "connections" to emptyList<Any>())))
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "read_power", name = "设备流程",
                kind = "FLOW", content = mapOf("version" to 1, "nodes" to listOf(
                    mapOf("nodeId" to "read", "type" to "DEVICE_READ", "name" to "读取设备",
                        "config" to mapOf("deviceId" to "99", "propertyKey" to "power"))),
                    "connections" to emptyList<Any>())))

            val input = ScadaImportInput("10", listOf("flows"))
            val missing = imports.preview("20", input)
            assertFalse(missing.canImport)
            assertEquals(1, missing.bindings.size)
            val mapped = input.copy(bindings = listOf(ScadaImportBinding("99", "power", "88", "sensor.power")))
            val plan = imports.preview("20", mapped)
            assertTrue(plan.canImport, plan.conflicts.toString())
            assertEquals(2, plan.accepted["flows"])
            assertEquals(1, plan.accepted["scripts"])
            assertEquals(1, plan.accepted["functions"])
            assertEquals(1, plan.accepted["variables"])
            val result = imports.apply("20", mapped.copy(expectedRevision = plan.targetRevision, sourceRevision = plan.sourceRevision))
            assertEquals(5, result.state.assets.size)
            val deviceFlow = result.state.assets.single { it.code == "read_power" }
            val nodes = deviceFlow.content["nodes"] as List<*>
            val config = (nodes.single() as Map<*, *>)["config"] as Map<*, *>
            assertEquals("88", config["deviceId"])
            assertEquals("sensor.power", config["propertyKey"])
            val service = ScadaFlowService(store, AssemblyReader(database, ModelDocumentStore(database)),
                DeviceSessionRegistry(AssemblyTestClient()), evaluator, TelemetryQueries(database))
            val run = service.run("20", "run_calculate", emptyMap())
            assertEquals(20, (run.outputs["answer"] as Number).toInt())
        }
    }

    @Test
    fun `画面和传递依赖整体引入并重建身份且来源及运行配置保留`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, context, store, imports ->
            seed(store)
            val runtime = ScadaRuntimeStore(database, store, context)
            runtime.configure("10", ScadaRuntimeConfiguration(store.state("10").revision, true, 1000, true, 30))
            val source = store.state("10")
            val original = persisted(database)
            val input = ScadaImportInput("10", listOf("views"))
            val plan = imports.preview("20", input)
            assertTrue(plan.canImport)
            assertEquals(mapOf("views" to 1, "variables" to 2, "functions" to 1, "scripts" to 0, "flows" to 0, "dashboards" to 0, "symbols" to 0, "controls" to 0, "apis" to 0), plan.accepted)
            assertEquals(original, persisted(database))
            val result = imports.apply("20", input.copy(expectedRevision = plan.targetRevision, sourceRevision = plan.sourceRevision))
            assertEquals("1", result.state.revision)
            assertEquals(4, result.state.assets.size)
            assertTrue(result.state.assets.none { target -> source.assets.any { it.id == target.id } })
            val variable = result.state.assets.single { it.code == "scaled" }
            val screen = result.state.assets.single { it.kind == "SCREEN" }
            assertContains(assemblyMapper.writeValueAsString(screen.content), "\"variableId\":\"${variable.id}\"")
            val preview = ScadaAssetPreview(store, TelemetryQueries(database), evaluator)
            val draft = ScadaResourceSave(variable.id, variable.revision, variable.code, variable.name, variable.kind, variable.content)
            assertEquals(18, preview.evaluate("20", ScadaPreviewInput(draft)).result.value)
            assertEquals("DISABLED", runtime.view("20").status)
            assertTrue(runtime.view("10").enabled)
            assertEquals(source, store.state("10"))
            assertEquals(result.state, store.state("20"))
            assertEquals(0L, runtime.history("20", variable.id, 0, 100, 1, 10).total)
            assertEquals("screen", result.state.layout["start"])
        }
    }

    @Test
    fun `预览后的任一项目变化拒绝整批提交且并发引入只成功一次`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { _, _, store, imports ->
            seed(store)
            val input = ScadaImportInput("10", listOf("views"))
            val plan = imports.preview("20", input)
            val command = input.copy(expectedRevision = plan.targetRevision, sourceRevision = plan.sourceRevision)
            val changing = object : ScadaEvaluator {
                override suspend fun evaluate(input: String): String {
                    val result = evaluator.evaluate(input)
                    store.saveResource("10", variable("later", 1))
                    return result
                }
            }
            assertEquals(409, assertFailsWith<BusinessException> { ScadaAssetImport(store, changing).apply("20", command) }.code)
            assertFalse(store.state("20").initialized)
            assertTrue(store.state("20").assets.isEmpty())
            val refreshed = imports.preview("20", input)
            val current = command.copy(sourceRevision = refreshed.sourceRevision)
            val results = coroutineScope {
                (1..2).map { async(Dispatchers.Default) { runCatching { imports.apply("20", current) } } }.awaitAll()
            }
            assertEquals(1, results.count { it.isSuccess })
            assertEquals(409, (results.single { it.isFailure }.exceptionOrNull() as BusinessException).code)
            assertEquals(4, store.state("20").assets.size)
        }
    }

    @Test
    fun `明确复用目标函数后使用其定义且不复制不需要的来源变量`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, _, store, imports ->
            seed(store)
            val existing = store.saveResource("20", function("Scale = x * 3")).assets.single()
            val source = store.state("10").assets.single { it.kind == "FUNCTION" }
            val input = ScadaImportInput("10", listOf("views"))
            assertFalse(imports.preview("20", input).canImport)
            val reuse = input.copy(reuseIds = listOf(source.id))
            val plan = imports.preview("20", reuse)
            assertTrue(plan.canImport)
            assertEquals(0, plan.accepted["functions"])
            assertEquals(1, plan.accepted["variables"])
            val result = imports.apply("20", reuse.copy(expectedRevision = plan.targetRevision, sourceRevision = plan.sourceRevision))
            assertEquals(existing, result.state.assets.single { it.kind == "FUNCTION" })
            assertFalse(result.state.assets.any { it.code == "base" })
            val value = result.state.assets.single { it.code == "scaled" }
            val preview = ScadaAssetPreview(store, TelemetryQueries(database), evaluator)
            val resource = ScadaResourceSave(value.id, value.revision, value.code, value.name, value.kind, value.content)
            assertEquals(12, preview.evaluate("20", ScadaPreviewInput(resource)).result.value)
        }
    }

    @Test
    fun `设备绑定必须显式映射且双方项目成员租户和工程权限不能绕过`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, context, store, imports ->
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_device(id,name,node_type,project_id,create_time) VALUES(99,'来源设备','DEVICE',10,CURRENT_TIMESTAMP),(88,'目标设备','DEVICE',20,CURRENT_TIMESTAMP)")
            }
            val resource = variable("pressure", 0).copy(content = mapOf("type" to "number", "source" to "DEVICE", "deviceId" to "99", "key" to "p"))
            val sourceVariable = store.saveResource("10", resource).assets.single()
            val drawing = screen(sourceVariable.id)
            store.saveDrawings("10", ScadaDrawingSave("1", listOf(drawing), emptyMap()))
            val input = ScadaImportInput("10", listOf("views"))
            val missing = imports.preview("20", input)
            assertFalse(missing.canImport)
            assertEquals(1, missing.bindings.size)
            val foreign = input.copy(bindings = listOf(ScadaImportBinding("99", "p", "99", "p")))
            assertFalse(imports.preview("20", foreign).canImport)
            val mapped = input.copy(bindings = listOf(ScadaImportBinding("99", "p", "88", "pressure")))
            val plan = imports.preview("20", mapped)
            val command = mapped.copy(expectedRevision = plan.targetRevision, sourceRevision = plan.sourceRevision)
            context.permissions = emptySet()
            assertFailsWith<AuthorizationException> { imports.apply("20", command) }
            context.permissions = setOf("scada:engineering:access")
            assertFailsWith<AuthorizationException> { imports.preview("30", input) }
            assertFailsWith<AuthorizationException> { imports.preview("20", input.copy(sourceProjectId = "30")) }
            assertFailsWith<ValidationException> { imports.preview("10", input) }
            context.tenant = 2
            assertFailsWith<BusinessException> { imports.apply("20", command) }
            context.tenant = 1
            assertFalse(store.state("20").initialized)
            val result = imports.apply("20", command)
            assertEquals("88", result.state.assets.single { it.kind == "VARIABLE" }.content["deviceId"])
            assertEquals("pressure", result.state.assets.single { it.kind == "VARIABLE" }.content["key"])
            assertEquals("99", store.state("10").assets.single { it.kind == "VARIABLE" }.content["deviceId"])
            database.transaction { it.execute("DELETE FROM iot_project_do_user_mapping WHERE iot_project_do_id=10") }
            assertFailsWith<AuthorizationException> { imports.preview("20", input) }
        }
    }

    private fun variable(code: String, value: Int) = ScadaResourceSave(expectedRevision = "0", code = code, name = code, kind = "VARIABLE",
        content = mapOf("type" to "number", "source" to "INTERNAL", "value" to value))

    private fun function(body: String) = ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "换算", kind = "FUNCTION",
        content = mapOf("params" to listOf("x"), "body" to body, "returns" to "number"))

    private fun screen(variableId: String) = mapOf("id" to "screen", "name" to "工艺画面",
        "scadaDrawing" to mapOf("nodes" to listOf(mapOf("binding" to mapOf("variableId" to variableId)))))

    private fun seed(store: ScadaAssetStore) {
        store.saveResource("10", variable("base", 10))
        store.saveResource("10", function("Scale = x * 2 + base"))
        val state = store.saveResource("10", variable("scaled", 0).copy(content = mapOf("type" to "number", "source" to "EXPRESSION", "expression" to "Scale(4)")))
        val calculated = state.assets.single { it.code == "scaled" }
        store.saveDrawings("10", ScadaDrawingSave(state.revision, listOf(screen(calculated.id)), emptyMap()))
        // 悬空引用已由保存守卫拒绝，无关变量改用内部变量表达，避免测试依赖非法状态。
        store.saveResource("10", variable("unrelated", 0))
    }

    private fun persisted(database: AssemblyDatabase) = database.read { connection ->
        listOf("iot_scada_asset", "iot_scada_state", "iot_scada_variable_latest", "iot_scada_variable_history").associateWith { table ->
            connection.rows("SELECT * FROM $table ORDER BY 1") { row -> (1..row.metaData.columnCount).map { row.getString(it) } }
        }
    }

    private suspend fun fixture(directory: Path, test: suspend (AssemblyDatabase, ScadaTestContext, ScadaAssetStore, ScadaAssetImport) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("import.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES(10,'来源','PROJECT',CURRENT_TIMESTAMP,3),(20,'目标','PROJECT',CURRENT_TIMESTAMP,3),(30,'其他','PROJECT',CURRENT_TIMESTAMP,3)")
                connection.execute("INSERT INTO iot_project_do_user_mapping VALUES(10,1),(20,1)")
            }
            val store = ScadaAssetStore(database, ProjectAccess(source, context), context)
            test(database, context, store, ScadaAssetImport(store, evaluator))
        }
    }
}
