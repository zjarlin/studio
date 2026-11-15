package site.addzero.biz.iot.scada

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.rows
import site.addzero.biz.iot.assembly.TelemetryQueries
import site.addzero.platform.core.*
import site.addzero.studio.scada.runtime.NodeScadaEvaluator
import site.addzero.studio.scada.runtime.ScadaNodeSettings
import java.sql.DriverManager
import java.nio.file.Path
import java.nio.file.Files
import java.util.UUID
import java.util.concurrent.Executors
import kotlin.test.*

@EnabledIfEnvironmentVariable(named = "IOT_TEST_JDBC_URL", matches = ".+")
class PostgresScadaAssetTest {
    @Test
    fun `数据库锁隔离多个连接的提交且租户资产投影到图节点`(@TempDir directory: Path) {
        val schema = "scada_" + UUID.randomUUID().toString().replace("-", "")
        val url = System.getenv("IOT_TEST_JDBC_URL")
        val user = System.getenv("IOT_TEST_DB_USER")
        val password = System.getenv("IOT_TEST_DB_PASSWORD") ?: ""
        DriverManager.getConnection(url, user, password).use { admin ->
            admin.createStatement().use { it.execute("CREATE SCHEMA $schema") }
            try {
                HikariDataSource(HikariConfig().apply {
                    jdbcUrl = url
                    username = user
                    this.password = password
                    maximumPoolSize = 4
                    connectionInitSql = "SET search_path TO $schema"
                }).use { source ->
                    source.connection.use { connection ->
                        connection.createStatement().use { statement ->
                            // 前置表：迁移脚本读写的既有结构（项目维度退役前的形状）。
                            statement.execute("""
                                CREATE TABLE iot_project(id bigint primary key,name text,deleted integer default 0,creator bigint);
                                CREATE TABLE iot_project_do_user_mapping(iot_project_do_id bigint,user_id bigint);
                                CREATE TABLE system_tenant(id bigint primary key,name text,status integer,create_time timestamp,account_count integer);
                                CREATE TABLE system_dict_data(dict_type text,value text);
                                CREATE TABLE iot_node(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,kind text,source_type text,source_id bigint,tenant_id bigint,archived boolean default false,UNIQUE(source_type,source_id));
                                CREATE TABLE base_node_relation(from_node_id bigint,to_node_id bigint,relation text);
                                CREATE TABLE device_category_mapping(iot_device_category_do_id bigint,device_id bigint);
                                CREATE TABLE iot_product(id bigint,category_id bigint,project_id bigint,deleted integer default 0);
                                CREATE TABLE iot_device(id bigint,project_id bigint,device_key text,deleted integer default 0);
                                CREATE TABLE iot_patrol_plan(id bigint,project_id bigint,tenant_id bigint,deleted integer default 0);
                                CREATE TABLE iot_patrol_task(id bigint,project_id bigint,tenant_id bigint,deleted integer default 0);
                                CREATE VIEW iot_asset_relation AS SELECT from_node_id,to_node_id,relation FROM base_node_relation;
                            """.trimIndent())
                        }
                    }
                    // 依次跑：组态资产表 → 变量运行时 → 告警列 → 退役项目维度 → 销毁项目表。
                    val migrations = listOf(
                        "V20261011_230000__scada_project_assets.sql",
                        "V20261011_234000__scada_variable_runtime.sql",
                        "V20261012_140000__scada_variable_alarm.sql",
                        "V20261013_140000__scada_asset_change_history.sql",
                        "V20261013_180000__scada_asset_change_digest.sql",
                        "V20261014_200000__scada_asset_change_snapshot.sql",
                        "V20261015_090000__scada_symbol_asset.sql",
                        "V20261111_180000__retire_project_dimension.sql",
                        "V20261111_190000__drop_iot_project.sql",
                        "V20261113_234500__scada_page_release.sql",
                        "V20261114_010000__global_symbols.sql",
                    )
                    for (migration in migrations) {
                        requireNotNull(javaClass.getResourceAsStream("/db/migration/$migration")).use { input ->
                            Files.copy(input, directory.resolve(migration))
                        }
                    }
                    Flyway.configure().dataSource(source).schemas(schema).defaultSchema(schema)
                        .locations("filesystem:$directory").baselineOnMigrate(true).baselineVersion("0")
                        .load().migrate()
                    val context = ScadaTestContext()
                    val database = AssemblyDatabase(source, context)
                    val store = ScadaAssetStore(database, context)
                    val command = ScadaResourceSave(expectedRevision = "0", code = "pressure", name = "压力", kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 12))
                    val saved = store.saveResource(command).assets.single()
                    val executor = Executors.newFixedThreadPool(2)
                    try {
                        val edits = (1..2).map { value -> executor.submit<Boolean> {
                            runCatching { store.saveResource(command.copy(id = saved.id, expectedRevision = "1", content = command.content + ("value" to value))) }.isSuccess
                        } }.map { it.get() }
                        assertEquals(1, edits.count { it })
                    } finally { executor.shutdownNow() }
                    assertEquals("2", store.state().assets.single().revision)
                    // 项目维度退役后，资产仍会在图里登记节点，但只带租户，不再产生 PROJECT 关系。
                    val nodes = database.read { connection ->
                        connection.rows("SELECT count(*) FROM iot_node WHERE source_type='iot_scada_asset' AND tenant_id=1 AND archived=false") { it.getInt(1) }.single()
                    }
                    assertEquals(1, nodes)
                    assertEquals(0, database.read { connection -> connection.rows("SELECT count(*) FROM iot_asset_relation WHERE relation='PROJECT'") { it.getInt(1) }.single() })
                    val runtime = ScadaRuntimeStore(database, store, context)
                    runtime.configure(ScadaRuntimeConfiguration("2", true, 1000, true, 30))
                    val contenders = Executors.newFixedThreadPool(2)
                    try {
                        val now = System.currentTimeMillis()
                        val claims = (1..2).map { contenders.submit<ScadaRuntimeClaim?> { runtime.claim(1, now) } }.map { it.get() }
                        assertEquals(1, claims.count { it != null })
                        val claim = requireNotNull(claims.single { it != null })
                        val sample = ScadaVariableReading(saved.id, "pressure", "压力", 12, "GOOD", now)
                        assertTrue(runtime.complete(claim, listOf(sample), null, now + 1))
                        assertFalse(runtime.complete(claim, listOf(sample), null, now + 2))
                        assertEquals(1L, runtime.history(saved.id, now - 1, now + 100, 1, 10).total)
                    } finally { contenders.shutdownNow() }
                    val beforePreview = store.state()
                    val runtimeBefore = runtime.view()
                    val preview = ScadaAssetPreview(store, TelemetryQueries(database), NodeScadaEvaluator(ScadaNodeSettings()), ScadaApiVariableSampler())
                    val draft = command.copy(id = saved.id, expectedRevision = "2", content = command.content + ("value" to 55))
                    val result = runBlocking { preview.evaluate(ScadaPreviewInput(draft)) }
                    assertEquals(55, result.result.value)
                    assertEquals(beforePreview, store.state())
                    assertEquals(runtimeBefore, runtime.view())
                    store.deleteResource(ScadaResourceDelete(saved.id, "2"))
                    assertEquals(0, database.read { connection ->
                        connection.rows("SELECT count(*) FROM iot_node WHERE source_type='iot_scada_asset' AND tenant_id=1 AND archived=false") { it.getInt(1) }.single()
                    })

                    // 工程包换租户：两个连接同时导入，只有一份落库，身份不与来源租户共用。
                    store.saveResource(command)
                    val bundle = store.exportBundle()
                    context.tenant = 2
                    val plan = store.planBundle(bundle)
                    assertTrue(plan.canImport)
                    assertEquals(1, plan.creates)
                    assertFalse(store.state().initialized)
                    val importers = Executors.newFixedThreadPool(2)
                    try {
                        // 并发的两次导入里只有一个真正落库，另一个看到已存在的标识后跳过。
                        val created = (1..2).map { importers.submit<Int> {
                            runCatching { store.importBundle(bundle).created }.getOrDefault(0)
                        } }.map { it.get() }
                        assertEquals(1, created.sum(), created.toString())
                    } finally { importers.shutdownNow() }
                    assertEquals(12, store.state().assets.single().content["value"])
                    assertEquals(1, store.state().assets.size)
                    val importedId = store.state().assets.single().id
                    assertEquals("DISABLED", runtime.view().status)
                    // 两个租户各有一份同标识资产，内部身份互不共用。
                    context.tenant = 1
                    assertNotEquals(store.state().assets.single().id, importedId)
                    verifyPagePublication(database, context, store)
                    verifyPageResolution(database, context)
                    context.permissions = setOf("scada:symbol:access")
                    val symbol = store.saveSymbol(ScadaResourceSave(
                        expectedRevision = "0", code = "custom_shared", name = "共享图元", kind = "SYMBOL",
                        content = mapOf("category" to "Example", "width" to 100, "height" to 100,
                            "parts" to listOf(mapOf("id" to "body", "d" to "M0 0H100V100H0Z", "fill" to "body", "stroke" to "outline", "strokeWidth" to 1)),
                            "ports" to emptyList<Any>(), "signals" to emptyList<Any>()),
                    )).single()
                    context.tenant = 2
                    assertEquals(symbol, store.symbols().single())
                    val change = store.changes(symbol.id, 1, 20, symbolsOnly = true).list.single()
                    assertEquals(symbol.content, store.version(symbol.id, change.id, symbolsOnly = true).content)
                    store.deleteResource(ScadaResourceDelete(symbol.id, symbol.revision), symbolsOnly = true)
                    val archivedSymbol = store.archived("SYMBOL", 1, 20).list.single()
                    store.restoreResource(ScadaResourceRestore(symbol.id, archivedSymbol.revision), symbolsOnly = true)
                    assertEquals(symbol.id, store.symbols().single().id)
                }
            } finally {
                admin.createStatement().use { it.execute("DROP SCHEMA $schema CASCADE") }
            }
        }
    }
}
