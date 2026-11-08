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

/**
 * 流程的 SCRIPT 节点：脚本资产可以被流程调用，形成「脚本资产 → 运行」闭环。
 * 脚本语义由共享解释器负责，流程只负责传参与回写。
 */
class ScadaFlowScriptNodeTest {
    @Test
    fun `直接运行流程必须具备工程权限`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, context, store ->
            store.saveResource("10", flow("protected", listOf(
                node("start", "INJECT", mapOf("variable" to "value", "value" to 1)),
            ), emptyList()))
            val service = ScadaFlowService(
                store,
                AssemblyReader(database, ModelDocumentStore(database)),
                DeviceSessionRegistry(AssemblyTestClient()),
                NodeScadaEvaluator(ScadaNodeSettings()),
                TelemetryQueries(database),
            )

            context.permissions = emptySet()
            assertFailsWith<AuthorizationException> { service.run("10", "protected", emptyMap()) }
        }
    }

    @Test
    fun `流程脚本节点调用脚本资产并把结果回写为流程输出`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, context, store ->
            store.saveResource("10", script("scale", "标定脚本", "scaled = 21 * 2\n__result = scaled"))
            store.saveResource("10", flow("run_scale", listOf(
                node("start", "INJECT", mapOf("variable" to "seed", "value" to 21)),
                node("call", "SCRIPT", mapOf("scriptCode" to "scale", "output" to "result")),
            ), listOf("start" to "call")))

            val service = ScadaFlowService(store, AssemblyReader(database, ModelDocumentStore(database)), DeviceSessionRegistry(AssemblyTestClient()), NodeScadaEvaluator(ScadaNodeSettings()), TelemetryQueries(database))
            val view = service.run("10", "run_scale", emptyMap())
            assertEquals("COMPLETED", view.state)
            assertEquals(42, (view.outputs["result"] as Number).toInt())
            assertTrue(view.logs.any { it.message.contains("call") }, view.logs.toString())
        }
    }

    @Test
    fun `脚本节点缺少标识或引用不存在的脚本都在保存前被拒绝`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { _, _, store ->
            // 缺少 scriptCode：保存流程时就被拒。
            assertFailsWith<ValidationException> {
                store.saveResource("10", flow("bad", listOf(node("call", "SCRIPT", emptyMap())), emptyList()))
            }
            // scriptCode 不合法（含连字符）。
            assertFailsWith<ValidationException> {
                store.saveResource("10", flow("bad2", listOf(node("call", "SCRIPT", mapOf("scriptCode" to "a-b"))), emptyList()))
            }
            // 目标脚本不存在：不保存悬空流程。
            val failure = assertFailsWith<ValidationException> {
                store.saveResource("10", flow("missing", listOf(node("call", "SCRIPT", mapOf("scriptCode" to "ghost"))), emptyList()))
            }
            assertTrue(failure.message.orEmpty().contains("脚本不存在：ghost"), failure.message.orEmpty())
        }
    }

    @Test
    fun `被流程引用的脚本不能删除`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { _, _, store ->
            val saved = store.saveResource("10", script("calcScript", "计算脚本", "__result = 42"))
            val script = saved.assets.single { it.kind == "SCRIPT" }
            store.saveResource("10", flow("run_calc", listOf(
                node("call", "SCRIPT", mapOf("scriptCode" to "calcScript", "output" to "answer")),
            ), emptyList()))

            val failure = assertFailsWith<BusinessException> {
                store.deleteResource("10", ScadaResourceDelete(script.id, script.revision))
            }
            assertEquals(409, failure.code)
            assertTrue(failure.message.orEmpty().contains("资产仍被引用"))
        }
    }

    @Test
    fun `脚本节点按共享解释器执行，过程变量可见于流程输出`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, context, store ->
            // 脚本若引用项目位号，守卫要求它真实存在；这里建一个位号并让脚本引用它。
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "seedValue", name = "种子值",
                kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 100)))
            store.saveResource("10", script("calc", "计算脚本", "total = seedValue + 4\n__result = total"))
            store.saveResource("10", flow("run_calc", listOf(
                node("a", "INJECT", mapOf("variable" to "seedValue", "value" to 3)),
                node("call", "SCRIPT", mapOf("scriptCode" to "calc", "output" to "totalOut")),
            ), listOf("a" to "call")))

            val service = ScadaFlowService(store, AssemblyReader(database, ModelDocumentStore(database)), DeviceSessionRegistry(AssemblyTestClient()), NodeScadaEvaluator(ScadaNodeSettings()), TelemetryQueries(database))
            val view = service.run("10", "run_calc", emptyMap())
            assertEquals(7, (view.outputs["totalOut"] as Number).toInt())
        }
    }

    @Test
    fun `脚本调用项目函数并读取函数依赖的位号`(@TempDir directory: Path) = runBlocking {
        fixture(directory) { database, _, store ->
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "seedValue", name = "种子值",
                kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 21)))
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "gain", name = "增益",
                kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 2)))
            store.saveResource("10", ScadaResourceSave(expectedRevision = "0", code = "Scale", name = "倍率函数",
                kind = "FUNCTION", content = mapOf("params" to listOf("x"), "paramTypes" to mapOf("x" to "number"),
                    "body" to "Scale = x * gain", "returns" to "number")))
            store.saveResource("10", script("calculate", "计算脚本", "__result = Scale(seedValue)"))
            store.saveResource("10", flow("run_calculate", listOf(
                node("call", "SCRIPT", mapOf("scriptCode" to "calculate", "output" to "answer")),
            ), emptyList()))

            val service = ScadaFlowService(store, AssemblyReader(database, ModelDocumentStore(database)), DeviceSessionRegistry(AssemblyTestClient()), NodeScadaEvaluator(ScadaNodeSettings()), TelemetryQueries(database))
            val view = service.run("10", "run_calculate", emptyMap())
            assertEquals(42, (view.outputs["answer"] as Number).toInt())
        }
    }

    private fun fixture(directory: Path, test: suspend (AssemblyDatabase, ScadaTestContext, ScadaAssetStore) -> Unit) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("flow-script.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(source, context)
            database.transaction { connection ->
                connection.execute("INSERT INTO iot_project(id,name,node_type,create_time,creator) VALUES (10,'项目甲','PROJECT',CURRENT_TIMESTAMP,3)")
                connection.execute("INSERT INTO iot_project_do_user_mapping VALUES(10,1)")
            }
            runBlocking { test(database, context, ScadaAssetStore(database, ProjectAccess(source, context), context)) }
        }
    }

    private fun script(code: String, name: String, source: String) = ScadaResourceSave(
        expectedRevision = "0", code = code, name = name, kind = "SCRIPT", content = mapOf("source" to source),
    )

    private fun node(nodeId: String, type: String, config: Map<String, Any?>) =
        mapOf("nodeId" to nodeId, "type" to type, "name" to nodeId, "config" to config)

    private fun flow(code: String, nodes: List<Map<String, Any?>>, links: List<Pair<String, String>>) = ScadaResourceSave(
        expectedRevision = "0", code = code, name = code, kind = "FLOW",
        content = mapOf(
            "version" to 1,
            "nodes" to nodes,
            "connections" to links.mapIndexed { index, pair ->
                mapOf("id" to "c$index", "fromNodeId" to pair.first, "fromPort" to "out",
                    "toNodeId" to pair.second, "toPort" to "in")
            },
        ),
    )
}
