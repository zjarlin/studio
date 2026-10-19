package site.addzero.biz.iot.scada

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.biz.iot.project.ProjectAccess
import site.addzero.platform.core.*
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import java.nio.file.Path
import kotlin.test.*

class ScadaAssetPreviewTest {
    @Test
    fun `未保存草稿在停用时试算且不初始化项目或修改资产租约最新值历史`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, context, store, preview ->
            val empty = persisted(database)
            val first = preview.evaluate("10", ScadaPreviewInput(variable()))
            assertEquals(10, first.result.value)
            assertEquals("0", first.projectRevision)
            assertEquals(empty, persisted(database))
            store.saveResource("10", variable())
            val saved = store.saveResource("10", function()).assets.single { it.kind == "FUNCTION" }
            val runtime = ScadaRuntimeStore(database, store, context)
            assertEquals("DISABLED", runtime.view("10").status)
            val input = ScadaPreviewInput(function().copy(id = saved.id, expectedRevision = saved.revision,
                content = function().content + ("body" to "Scale = x * 3 + temperature")), listOf(4))
            val before = persisted(database)
            val result = preview.evaluate("10", input)
            assertEquals(22, result.result.value)
            assertEquals("GOOD", result.result.quality)
            assertEquals("2", result.projectRevision)
            assertEquals(10, result.result.inputs.single().value)
            assertEquals(before, persisted(database))
            runtime.configure("10", ScadaRuntimeConfiguration("2", true, 1000, true, 30))
            val claim = requireNotNull(runtime.claim("10", 1, System.currentTimeMillis()))
            val active = persisted(database)
            assertEquals(22, preview.evaluate("10", input).result.value)
            assertEquals(active, persisted(database))
            val variable = store.state("10").assets.single { it.kind == "VARIABLE" }
            assertTrue(runtime.complete(claim, listOf(ScadaVariableReading(variable.id, variable.code, variable.name, 10, "GOOD", result.evaluatedAt)), null, result.evaluatedAt + 1))
            val recorded = persisted(database)
            preview.evaluate("10", input)
            assertEquals(recorded, persisted(database))
            val text = function().copy(code = "Echo", content = mapOf("params" to listOf("x"), "body" to "Echo = x", "returns" to "string"))
            val literal = "中文\"\nEcho = 123\\"
            assertEquals(literal, preview.evaluate("10", ScadaPreviewInput(text, listOf(literal))).result.value)
        }
    }

    @Test
    fun `草稿试算校验项目租户工程权限当前资产修订和参数`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, context, store, preview ->
            val saved = store.saveResource("10", variable()).assets.single()
            val input = ScadaPreviewInput(variable().copy(id = saved.id, expectedRevision = "1"))
            assertFailsWith<AuthorizationException> { preview.evaluate("20", input) }
            context.tenant = 2
            assertFailsWith<NotFoundException> { preview.evaluate("10", input) }
            context.tenant = 1
            context.permissions = emptySet()
            assertFailsWith<AuthorizationException> { preview.evaluate("10", input) }
            context.permissions = setOf("scada:engineering:access")
            store.saveResource("10", input.resource.copy(content = variable().content + ("value" to 20)))
            assertEquals(409, assertFailsWith<BusinessException> { preview.evaluate("10", input) }.code)
            assertFailsWith<BusinessException> { preview.evaluate("10", ScadaPreviewInput(variable())) }
            assertFailsWith<ValidationException> { preview.evaluate("10", ScadaPreviewInput(function(), listOf(mapOf("bad" to 1)))) }
            assertFailsWith<ValidationException> { preview.evaluate("10", ScadaPreviewInput(function(), listOf("x".repeat(16385)))) }
            assertEquals("BAD", preview.evaluate("10", ScadaPreviewInput(function(), emptyList())).result.quality)
            val device = variable().copy(id = saved.id, expectedRevision = "2", content = mapOf("source" to "DEVICE", "type" to "number", "deviceId" to "99", "key" to "temperature"))
            assertFailsWith<AuthorizationException> { preview.evaluate("10", ScadaPreviewInput(device)) }
            database.transaction { it.execute("DELETE FROM iot_project_do_user_mapping") }
            assertFailsWith<AuthorizationException> { preview.evaluate("10", input) }
        }
    }

    @Test
    fun `后台试算读取真实设备遥测并将坏质量传播到函数`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, _, store, preview ->
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_device(id,name,node_type,project_id,create_time) VALUES(99,'采样设备','DEVICE',10,CURRENT_TIMESTAMP)")
                val node = connection.rows("SELECT id FROM iot_node WHERE source_type='iot_device' AND source_id=99") { it.getLong(1) }.single()
                val property = database.node(connection, "PROPERTY", node)
                connection.execute("INSERT INTO iot_interaction_instance(id,identifier,kind) VALUES(?,'temperature','PROPERTY')", property)
                connection.execute("INSERT INTO iot_aggregate_latest(property_id,device_node_id,sampled_at,identifier,value,quality,source_time) VALUES(?,?,CURRENT_TIMESTAMP,'temperature','5','OK',?)", property, node, System.currentTimeMillis())
            }
            store.saveResource("10", variable().copy(content = mapOf("source" to "DEVICE", "type" to "number", "deviceId" to "99", "key" to "temperature")))
            val input = ScadaPreviewInput(function(), listOf(2))
            val before = persisted(database)
            assertEquals(9, preview.evaluate("10", input).result.value)
            assertEquals(before, persisted(database))
            database.transaction { it.execute("UPDATE iot_aggregate_latest SET value=NULL,quality='BAD'") }
            val bad = preview.evaluate("10", input).result
            assertEquals("BAD", bad.quality)
            assertNull(bad.value)
            assertEquals("BAD", bad.inputs.single().quality)
            database.transaction { it.execute("UPDATE iot_aggregate_latest SET value='5',quality='OK',source_time=1") }
            assertEquals("STALE", preview.evaluate("10", input).result.quality)
            database.transaction { it.execute("DELETE FROM iot_aggregate_latest") }
            assertEquals("MISSING", preview.evaluate("10", input).result.quality)
            val loop = function().copy(content = function().content + ("body" to "while true Scale = 1 end"))
            assertContains(preview.evaluate("10", ScadaPreviewInput(loop, listOf(1))).result.message.orEmpty(), "步数")
        }
    }

    @Test
    fun `控制点值试算只读已保存修订并校验权限绑定和设备质量`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, context, store, preview ->
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_device(id,name,node_type,project_id,create_time) VALUES(99,'采样设备','DEVICE',10,CURRENT_TIMESTAMP)")
                val node = connection.rows("SELECT id FROM iot_node WHERE source_type='iot_device' AND source_id=99") { it.getLong(1) }.single()
                val property = database.node(connection, "PROPERTY", node)
                connection.execute("INSERT INTO iot_interaction_instance(id,identifier,kind) VALUES(?,'temperature','PROPERTY')", property)
                connection.execute("INSERT INTO iot_aggregate_latest(property_id,device_node_id,sampled_at,identifier,value,quality,source_time) VALUES(?,?,CURRENT_TIMESTAMP,'temperature','5','OK',?)", property, node, System.currentTimeMillis())
            }
            val device = store.saveResource("10", variable().copy(content = mapOf("source" to "DEVICE", "type" to "number", "deviceId" to "99", "key" to "temperature"))).assets.single()
            val content = mapOf(
                "version" to 1,
                "fbd" to mapOf("tags" to listOf(mapOf("key" to "temperature", "value" to "80", "variableId" to device.id)),
                    "blocks" to listOf(mapOf("id" to "high", "type" to "GT", "inputs" to mapOf("a" to "#temperature", "b" to "=10")))),
                "sfc" to mapOf("tags" to emptyList<Any>(), "steps" to listOf(mapOf("id" to "idle", "type" to "INITIAL")), "transitions" to emptyList<Any>()),
            )
            val draft = ScadaResourceSave(expectedRevision = "0", code = "control_main", name = "主逻辑", kind = "CONTROL_LOGIC", content = content)
            val control = store.saveResource("10", draft).assets.single { it.kind == "CONTROL_LOGIC" }
            val input = ScadaControlPreviewInput(control.id, control.revision, "fbd")
            val before = persisted(database)
            val good = preview.control("10", input).result
            assertEquals("GOOD", good.quality)
            assertEquals(5, good.inputs.single().value)
            val value = good.value as Map<*, *>
            val high = (value["outputs"] as Map<*, *>)["high"] as Map<*, *>
            assertEquals(false, high["Q"])
            assertEquals(before, persisted(database))
            assertFailsWith<BusinessException> { store.deleteResource("10", ScadaResourceDelete(device.id, device.revision)) }
            val missing = content + ("fbd" to mapOf("tags" to listOf(mapOf("key" to "temperature", "value" to "0", "variableId" to "foreign")), "blocks" to emptyList<Any>()))
            assertFailsWith<ValidationException> { store.saveResource("10", draft.copy(code = "bad", content = missing)) }
            assertFailsWith<AuthorizationException> { preview.control("20", input) }
            context.permissions = emptySet()
            assertFailsWith<AuthorizationException> { preview.control("10", input) }
            context.permissions = setOf("scada:engineering:access")
            assertEquals(409, assertFailsWith<BusinessException> { preview.control("10", input.copy(expectedRevision = "0")) }.code)
            assertFailsWith<ValidationException> { preview.control("10", input.copy(mode = "other")) }
            database.transaction { it.execute("UPDATE iot_aggregate_latest SET value=NULL,quality='BAD'") }
            val bad = preview.control("10", input).result
            assertEquals("BAD", bad.quality)
            assertNull(bad.value)
            database.transaction { it.execute("UPDATE iot_aggregate_latest SET value='5',quality='OK',source_time=1") }
            assertEquals("STALE", preview.control("10", input).result.quality)
            database.transaction { it.execute("DELETE FROM iot_aggregate_latest") }
            assertEquals("MISSING", preview.control("10", input).result.quality)
            store.deleteResource("10", ScadaResourceDelete(control.id, control.revision))
            assertFailsWith<NotFoundException> { preview.control("10", input) }
            val exported = exportBundle(listOf(device, control), emptyMap(), "1", 1000)
            val bundled = exported.assets.single { it.kind == "CONTROL_LOGIC" }.content
            val restored = fromBundleContent(bundled, mapOf(device.code to "bundle-id"))
            assertEquals(setOf("bundle-id"), controlVariables(restored))
            assertFailsWith<ValidationException> { fromBundleContent(bundled, emptyMap()) }
            val remapped = control.importContent(mapOf(device.id to "new-id"))
            assertEquals(setOf("new-id"), controlVariables(remapped))
            assertFailsWith<ValidationException> { control.importContent(emptyMap()) }
        }
    }

    private fun persisted(database: AssemblyDatabase) = database.read { connection ->
        listOf("iot_scada_asset", "iot_scada_state", "iot_scada_variable_latest", "iot_scada_variable_history", "iot_aggregate_latest").associateWith { table ->
            connection.rows("SELECT * FROM $table ORDER BY 1") { row ->
                (1..row.metaData.columnCount).map { row.getString(it) }
            }
        }
    }

    private suspend fun fixture(directory: Path, test: suspend (AssemblyDatabase, ScadaTestContext, ScadaAssetStore, ScadaAssetPreview) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("preview.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES (10,'项目甲','PROJECT',CURRENT_TIMESTAMP,3),(20,'项目乙','PROJECT',CURRENT_TIMESTAMP,3)")
                connection.execute("INSERT INTO iot_project_do_user_mapping VALUES(10,1)")
            }
            val store = ScadaAssetStore(database, ProjectAccess(source, context), context)
            test(database, context, store, ScadaAssetPreview(store, TelemetryQueries(database), NodeScadaEvaluator(ScadaNodeSettings())))
        }
    }

    private fun variable() = ScadaResourceSave(expectedRevision = "0", code = "temperature", name = "温度", kind = "VARIABLE",
        content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 10))
    private fun function() = ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "换算", kind = "FUNCTION",
        content = mapOf("params" to listOf("x"), "body" to "Scale = x * 2 + temperature", "returns" to "number"))
}
