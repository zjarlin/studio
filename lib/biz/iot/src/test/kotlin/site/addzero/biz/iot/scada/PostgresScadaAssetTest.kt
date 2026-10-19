package site.addzero.biz.iot.scada

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.runBlocking
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.execute
import site.addzero.biz.iot.assembly.rows
import site.addzero.biz.iot.assembly.TelemetryQueries
import site.addzero.biz.iot.project.ProjectAccess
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
    fun `数据库锁隔离多个连接的提交且图关系实时投影`(@TempDir directory: Path) {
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
                            statement.execute("""
                                CREATE TABLE iot_project(id bigint primary key,name text,deleted integer default 0,creator bigint);
                                CREATE TABLE iot_project_do_user_mapping(iot_project_do_id bigint,user_id bigint);
                                CREATE TABLE iot_node(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,kind text,source_type text,source_id bigint,tenant_id bigint,archived boolean default false,UNIQUE(source_type,source_id));
                                CREATE TABLE base_node_relation(from_node_id bigint,to_node_id bigint,relation text);
                                CREATE TABLE device_category_mapping(iot_device_category_do_id bigint,device_id bigint);
                                CREATE TABLE iot_product(id bigint,category_id bigint,project_id bigint);
                                CREATE TABLE iot_device(id bigint,project_id bigint,deleted integer default 0);
                                CREATE VIEW iot_asset_relation AS SELECT * FROM base_node_relation;
                                INSERT INTO iot_project(id,name,creator) VALUES(10,'测试项目',1);
                                INSERT INTO iot_node(kind,source_type,source_id,tenant_id) VALUES('PROJECT','iot_project',10,1);
                            """.trimIndent())
                        }
                    }
                    for (migration in listOf("V20261011_230000__scada_project_assets.sql", "V20261011_234000__scada_variable_runtime.sql")) {
                    requireNotNull(javaClass.getResourceAsStream("/db/migration/$migration")).use { input ->
                        Files.copy(input, directory.resolve(migration))
                    }
                    }
                    Flyway.configure().dataSource(source).schemas(schema).defaultSchema(schema)
                        .locations("filesystem:$directory").baselineOnMigrate(true).baselineVersion("0")
                        .load().migrate()
                    val context = ScadaTestContext()
                    val database = AssemblyDatabase(source, context)
                    val store = ScadaAssetStore(database, ProjectAccess(source, context), context)
                    val command = ScadaResourceSave(expectedRevision = "0", code = "pressure", name = "压力", kind = "VARIABLE", content = mapOf("type" to "number", "source" to "INTERNAL", "value" to 12))
                    val saved = store.saveResource("10", command).assets.single()
                    val executor = Executors.newFixedThreadPool(2)
                    try {
                        val edits = (1..2).map { value -> executor.submit<Boolean> {
                            runCatching { store.saveResource("10", command.copy(id = saved.id, expectedRevision = "1", content = command.content + ("value" to value))) }.isSuccess
                        } }.map { it.get() }
                        assertEquals(1, edits.count { it })
                    } finally { executor.shutdownNow() }
                    assertEquals("2", store.state("10").assets.single().revision)
                    val edges = database.read { connection -> connection.rows("SELECT count(*) FROM iot_asset_relation WHERE relation='PROJECT'") { it.getInt(1) }.single() }
                    assertEquals(1, edges)
                    val runtime = ScadaRuntimeStore(database, store, context)
                    runtime.configure("10", ScadaRuntimeConfiguration("2", true, 1000, true, 30))
                    val contenders = Executors.newFixedThreadPool(2)
                    try {
                        val now = System.currentTimeMillis()
                        val claims = (1..2).map { contenders.submit<ScadaRuntimeClaim?> { runtime.claim("10", 1, now) } }.map { it.get() }
                        assertEquals(1, claims.count { it != null })
                        val claim = requireNotNull(claims.single { it != null })
                        val sample = ScadaVariableReading(saved.id, "pressure", "压力", 12, "GOOD", now)
                        assertTrue(runtime.complete(claim, listOf(sample), null, now + 1))
                        assertFalse(runtime.complete(claim, listOf(sample), null, now + 2))
                        assertEquals(1L, runtime.history("10", saved.id, now - 1, now + 100, 1, 10).total)
                    } finally { contenders.shutdownNow() }
                    val beforePreview = store.state("10")
                    val runtimeBefore = runtime.view("10")
                    val preview = ScadaAssetPreview(store, TelemetryQueries(database), NodeScadaEvaluator(ScadaNodeSettings()))
                    val draft = command.copy(id = saved.id, expectedRevision = "2", content = command.content + ("value" to 55))
                    val result = runBlocking { preview.evaluate("10", ScadaPreviewInput(draft)) }
                    assertEquals(55, result.result.value)
                    assertEquals(beforePreview, store.state("10"))
                    assertEquals(runtimeBefore, runtime.view("10"))
                    store.deleteResource("10", ScadaResourceDelete(saved.id, "2"))
                    assertEquals(0, database.read { connection -> connection.rows("SELECT count(*) FROM iot_asset_relation WHERE relation='PROJECT'") { it.getInt(1) }.single() })
                    database.transaction { connection ->
                        connection.execute("INSERT INTO iot_project(id,name,creator) VALUES(20,'目标项目',1)")
                        connection.execute("INSERT INTO iot_node(kind,source_type,source_id,tenant_id) VALUES('PROJECT','iot_project',20,1)")
                    }
                    store.saveResource("10", command)
                    val imports = ScadaAssetImport(store, NodeScadaEvaluator(ScadaNodeSettings()))
                    val input = ScadaImportInput("10", listOf("variables"))
                    val plan = runBlocking { imports.preview("20", input) }
                    assertTrue(plan.canImport)
                    assertFalse(store.state("20").initialized)
                    val transfer = input.copy(sourceRevision = plan.sourceRevision, expectedRevision = plan.targetRevision)
                    val importers = Executors.newFixedThreadPool(2)
                    try {
                        val results = (1..2).map { importers.submit<Boolean> {
                            runCatching { runBlocking { imports.apply("20", transfer) } }.isSuccess
                        } }.map { it.get() }
                        assertEquals(1, results.count { it })
                    } finally { importers.shutdownNow() }
                    assertEquals(12, store.state("20").assets.single().content["value"])
                    assertNotEquals(store.state("10").assets.single().id, store.state("20").assets.single().id)
                    assertEquals("DISABLED", runtime.view("20").status)
                }
            } finally {
                admin.createStatement().use { it.execute("DROP SCHEMA $schema CASCADE") }
            }
        }
    }
}
