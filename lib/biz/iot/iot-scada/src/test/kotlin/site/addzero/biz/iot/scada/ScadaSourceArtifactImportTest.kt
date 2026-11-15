package site.addzero.biz.iot.scada

import io.ktor.client.request.*
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.server.routing.routing
import io.ktor.server.testing.TestApplication
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.*
import site.addzero.biz.iot.scada.generated.controller.IotScadaAssetController
import site.addzero.iot.runtime.DeviceSessionRegistry
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.*

/** 消费本轮真实编译产物；只有显式提供隔离构建产物时才执行，不连接外部数据库。 */
@EnabledIfEnvironmentVariable(named = "SCADA_SOURCE_ARTIFACTS", matches = ".+")
class ScadaSourceArtifactImportTest {
    @Test
    fun `源码资产经过真实Controller导入后完整重开并跨租户共享图元`(@TempDir directory: Path) {
        val artifactPath = Path.of(System.getenv("SCADA_SOURCE_ARTIFACTS"))
        val document = assemblyMapper.readTree(Files.readString(artifactPath))
        val entries = document.path("assets")
        val incoming = (0 until entries.size()).map { index ->
            assemblyMapper.treeToValue(entries.get(index), ScadaBundleAsset::class.java)
        }
        assertTrue(incoming.isNotEmpty(), "产物包不能为空")
        assertEquals(incoming.size, incoming.map { it.code }.distinct().size)
        val definitions = incoming.filter { it.kind == "SYMBOL" }
        assertTrue(definitions.isNotEmpty())
        assertTrue(definitions.all { it.code.startsWith("custom_") })
        val symbols = ScadaBundle(SCADA_BUNDLE_FORMAT, 1, "0", 0, definitions, emptyMap())
        val bundle = ScadaBundle(SCADA_BUNDLE_FORMAT, 1, "0", 0, incoming, emptyMap())
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("source-artifacts.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            migrateScadaTestDatabase(dataSource, config)
            val context = ScadaTestContext()
            val database = AssemblyDatabase(dataSource, context)
            val store = ScadaAssetStore(database, context)
            val testApp = TestApplication {
                application {
                    configurePlatformWeb()
                    val evaluator = NodeScadaEvaluator(ScadaNodeSettings())
                    val telemetry = TelemetryQueries(database)
                    val reader = AssemblyReader(database, ModelDocumentStore(database))
                    val sessions = DeviceSessionRegistry(AssemblyTestClient())
                    val flows = ScadaFlowService(store, reader, sessions, evaluator, telemetry)
                    val controller = IotScadaAssetController(
                        store, ScadaRuntimeStore(database, store, context),
                        ScadaAssetPreview(store, telemetry, evaluator, ScadaApiVariableSampler()), flows,
                        ScadaActionService(store, reader, sessions, flows),
                        ScadaPageStore(database, context, store),
                    )
                    routing { controller.install(this) }
                }
            }
            // 数百MiB的显式整包验收使用五分钟上限，不改变Ktor通用测试或生产超时。
            runBlocking {
                try {
                    withTimeout(300_000L) {
                        testApp.start()
                        val client = testApp.client
                        println("SOURCE_ARTIFACT_IMPORT phase=symbols-start assets=${definitions.size}")
                        val symbolResponse = client.post("/iot/scada-asset/symbols/bundle") {
                            contentType(ContentType.Application.Json)
                            setBody(assemblyMapper.writeValueAsString(symbols))
                        }.bodyAsText()
                        assertContains(symbolResponse, "\"created\":${definitions.size}")
                        println("SOURCE_ARTIFACT_IMPORT phase=symbols-saved")
                        val response = client.post("/iot/scada-asset/bundle") {
                            contentType(ContentType.Application.Json)
                            setBody(assemblyMapper.writeValueAsString(bundle))
                        }.bodyAsText()
                        assertContains(response, "\"created\":${incoming.size - definitions.size}")
                        println("SOURCE_ARTIFACT_IMPORT phase=tenant-assets-saved")
                        val api = incoming.firstOrNull { it.kind == "API" }
                        if (api != null) {
                            // 运行用户只能读当前租户的单条接口声明，不能借全局图元读到其它租户接口。
                            context.permissions = emptySet()
                            val apiResponse = client.get("/iot/scada-asset/apis/${api.code}").bodyAsText()
                            val apiDocument = assemblyMapper.readTree(apiResponse)
                            assertEquals(0, apiDocument.path("code").asInt())
                            assertEquals(assemblyMapper.valueToTree(api.content), apiDocument.path("data"))
                            context.tenant = 2
                            val unavailable = client.get("/iot/scada-asset/apis/${api.code}").bodyAsText()
                            assertEquals(404, assemblyMapper.readTree(unavailable).path("code").asInt())
                        }
                    }
                } finally {
                    withContext(NonCancellable) { testApp.stop() }
                }
            }
        }
        // 关闭原连接池后重开物理数据库，避免同一连接掩盖持久化缺陷。
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            val context = ScadaTestContext()
            val database = AssemblyDatabase(dataSource, context)
            val reopened = ScadaAssetStore(database, context)
            val actual = reopened.state().assets.associateBy { it.code }
            assertEquals(incoming.size, actual.size)
            val assetIds = actual.mapValues { it.value.id }
            for (asset in incoming) {
                val saved = assertNotNull(actual[asset.code])
                assertEquals(asset.kind, saved.kind)
                // 图纸导入会还原引用并补空 binding；图元原文件与编译产物则逐字保留。
                val expected = fromBundleContent(asset.content, assetIds)
                assertEquals(assemblyMapper.readTree(assemblyMapper.writeValueAsString(expected)),
                    assemblyMapper.readTree(assemblyMapper.writeValueAsString(saved.content)))
            }
            val repeated = reopened.importBundle(bundle)
            assertEquals(0, repeated.created)
            assertEquals(incoming.size, repeated.skipped)
            val savedSymbols = reopened.symbols()
            context.tenant = 2
            assertEquals(savedSymbols, reopened.symbols())
            assertTrue(reopened.state().assets.none { it.kind == "SCREEN" || it.kind == "API" })
            println("SOURCE_ARTIFACT_IMPORT assets=${incoming.size} symbols=${definitions.size} reopened=true shared=true idempotent=true")
        }
    }
}
