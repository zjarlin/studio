package site.addzero.biz.iot.assembly

import io.ktor.server.testing.testApplication
import io.ktor.server.routing.routing
import io.ktor.client.request.post
import io.ktor.client.statement.bodyAsText
import site.addzero.platform.web.configurePlatformWeb
import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.*
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import site.addzero.iot.model.ThingModels
import site.addzero.iot.runtime.PropertySample
import site.addzero.platform.core.ValidationException
import java.sql.DriverManager
import java.time.Instant
import java.util.UUID

@EnabledIfEnvironmentVariable(named = "IOT_TEST_JDBC_URL", matches = ".+")
class AssemblyStoreIntegrationTest {
    private val schema = "assembly_" + UUID.randomUUID().toString().replace("-", "")
    private lateinit var services: AssemblyTestServices
    private val product = AssemblyOwner(AssemblyKind.PRODUCT, "1")
    private val device = AssemblyOwner(AssemblyKind.DEVICE, "2")
    private val second = AssemblyOwner(AssemblyKind.DEVICE, "3")
    private val document = """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Example meter","properties":{"temperature":{"type":"number","readOnly":false}}}"""

    @BeforeEach
    fun prepare() {
        DriverManager.getConnection(System.getenv("IOT_TEST_JDBC_URL"), System.getenv("IOT_TEST_DB_USER"), System.getenv("IOT_TEST_DB_PASSWORD") ?: "").use {
            it.createStatement().use { statement -> statement.execute("CREATE SCHEMA $schema") }
        }
        services = AssemblyTestServices(HikariDataSource(HikariConfig().apply {
            jdbcUrl = System.getenv("IOT_TEST_JDBC_URL")
            username = System.getenv("IOT_TEST_DB_USER")
            password = System.getenv("IOT_TEST_DB_PASSWORD") ?: ""
            maximumPoolSize = 4
            connectionInitSql = "SET search_path TO ${this@AssemblyStoreIntegrationTest.schema}"
        }))
        sql("CREATE TABLE iot_device(id bigint primary key,deleted int default 0,product_id bigint); CREATE TABLE iot_product(id bigint primary key,deleted int default 0)")
        sql("CREATE TABLE iot_device_data(id bigint,device_id bigint,attribute_key text,attribute_value text,upload_time timestamp,create_time timestamp)")
        sql("CREATE TABLE iot_import_note(source_type text,source_id bigint,reason text,document jsonb)")
        for (file in listOf("V20260915_180000__iot_aggregate_foundation.sql", "V20260915_183000__iot_aggregate_history.sql", "V20260915_186000__iot_product_relation_projection.sql", "V20260917_120000__iot_interaction_binding_quadratic.sql", "V20260922_100000__iot_snowflake_graph_unification.sql"))
            sql(requireNotNull(javaClass.getResourceAsStream("/db/migration/$file")).bufferedReader().use { it.readText() })
        sql("""INSERT INTO iot_product(id) VALUES(1); INSERT INTO iot_device(id) VALUES(2),(3);
            INSERT INTO iot_node(id,kind,source_type,source_id) VALUES(1001,'PRODUCT','iot_product',1),(1002,'DEVICE','iot_device',2),(1003,'DEVICE','iot_device',3);
            INSERT INTO iot_assembly_state(owner_id,revision) SELECT id,0 FROM iot_node;""")
    }

    @AfterEach
    fun cleanup() {
        if (::services.isInitialized) {
            sql("DROP SCHEMA $schema CASCADE")
            services.source.close()
        }
    }

    @Test
    fun `移除装配属性清除最新值但保留历史`() {
        val view = saveDevice()
        val property = view.configuration.properties.single()
        val at = Instant.now()
        val sample = PropertySample(requireNotNull(property.id), property.key, 42L, 42L, "OK")
        services.telemetry.append(view, requireNotNull(view.configuration.connections.single().id), listOf(sample), at, 0)
        services.writer.save(device, view.configuration.copy(modelId = null, properties = emptyList(), enabled = false))
        val queries = TelemetryQueries(services.database)
        assertTrue(queries.latest(device).isEmpty())
        assertEquals(1, queries.history(device, at.minusSeconds(1), at.plusSeconds(1), null, 10).size)
        val count = services.database.read { it.rows("SELECT count(*) FROM iot_aggregate_latest") { row -> row.getInt(1) }.single() }
        assertEquals(0, count)
    }

    @Test
    fun `history pages are bounded disjoint and scoped to the aggregate`() {
        val view = saveDevice()
        val property = view.configuration.properties.single()
        val at = Instant.now()
        repeat(3) { value ->
            val sample = PropertySample(requireNotNull(property.id), property.key, value.toLong(), value.toLong(), "OK")
            services.telemetry.append(view, requireNotNull(view.configuration.connections.single().id), listOf(sample), at.plusMillis(value.toLong()), 0)
        }
        val queries = TelemetryQueries(services.database)
        val first = queries.historyPage(device, at.minusSeconds(1), at.plusSeconds(1), 1, 2)
        val last = queries.historyPage(device, at.minusSeconds(1), at.plusSeconds(1), 2, 2)
        assertEquals(3L, first.total)
        assertEquals(2, first.list.size)
        assertEquals(1, last.list.size)
        assertTrue(first.list.map { it.id }.intersect(last.list.map { it.id }.toSet()).isEmpty())
        assertEquals(0L, queries.historyPage(second, at.minusSeconds(1), at.plusSeconds(1), 1, 2).total)
        assertThrows(IllegalArgumentException::class.java) { queries.historyPage(device, at, at.plusSeconds(1), 0, 2) }
    }

    @Test
    fun `history page 的点位筛选同时作用于总数与当前页`() {
        // 物模型必须显式声明第二个点位，否则装配保存会拒绝未声明的属性。
        val twoPoints = document.replace(
            "\"temperature\":{\"type\":\"number\",\"readOnly\":false}",
            "\"temperature\":{\"type\":\"number\",\"readOnly\":false},\"humidity\":{"
                + "\"type\":\"number\",\"readOnly\":false}")
        val model = services.models.publish(ModelPublishInput("meter-two-points", twoPoints))
        val view = services.writer.save(device, configured("0", model.id).copy(properties = listOf(
            PropertyConfiguration(key = "temperature", connectionId = "draft:main", readAddress = "temperature", writeAddress = "temperature"),
            PropertyConfiguration(key = "humidity", connectionId = "draft:main", readAddress = "humidity", writeAddress = "humidity"))))
        val connectionId = requireNotNull(view.configuration.connections.single().id)
        val at = Instant.now()
        view.configuration.properties.forEachIndexed { index, property ->
            services.telemetry.append(view, connectionId,
                listOf(PropertySample(requireNotNull(property.id), property.key, index.toLong(), index.toLong(), "OK")),
                at.plusMillis(index.toLong()), 0)
        }
        val queries = TelemetryQueries(services.database)
        assertEquals(2L, queries.historyPage(device, at.minusSeconds(1), at.plusSeconds(1), 1, 10).total)
        val filtered = queries.historyPage(device, at.minusSeconds(1), at.plusSeconds(1), 1, 10, "temperature")
        assertEquals(1L, filtered.total)
        assertEquals(listOf("temperature"), filtered.list.map { it.sample.key })
        // 空字符串等价于不筛选：界面清空筛选时不能把结果全部过滤掉。
        assertEquals(2L, queries.historyPage(device, at.minusSeconds(1), at.plusSeconds(1), 1, 10, " ").total)
        // 不存在的点位返回空页，而不是退回未筛选的结果。
        assertEquals(0L, queries.historyPage(device, at.minusSeconds(1), at.plusSeconds(1), 1, 10, "missing").total)
    }

    @Test
    fun `typed product projection and assembly share one relation and revision fence`() {
        sql("INSERT INTO iot_device_product_link(device_id,product_id) VALUES(2,1)")
        val assigned = services.reader.get(device)
        assertEquals("1", assigned.configuration.productId)
        assertEquals("1", assigned.revision)
        services.writer.save(device, assigned.configuration.copy(productId = null))
        val count = services.database.read { it.rows("SELECT count(*) FROM iot_device_product_link WHERE device_id=2") { row -> row.getInt(1) }.single() }
        assertEquals(0, count)
    }

    @Test
    fun `Int64 telemetry remains a JSON number through persistence`() {
        val view = saveDevice()
        val property = view.configuration.properties.single()
        val sample = PropertySample(requireNotNull(property.id), property.key, 34L, 34L, "OK")
        services.telemetry.append(view, requireNotNull(view.configuration.connections.single().id), listOf(sample), Instant.now(), 0)
        val type = services.database.read { it.rows("SELECT jsonb_typeof(value) FROM iot_aggregate_latest WHERE property_id=?", property.id.nodeId()) { row -> row.getString(1) }.single() }
        assertEquals("number", type)
    }

    @Test
    fun `schema numeric values bypass host ID serialization in real aggregate routes`() = testApplication {
        saveDevice()
        services.client.value = 34L
        application {
            configurePlatformWeb()
            routing { services.controller().install(this, AssemblyKind.DEVICE) }
        }
        val response = client.post("/assembly/read?id=2")
        val body = services.database.mapper.readTree(response.bodyAsText())
        assertEquals(0, body["code"].asInt())
        assertTrue(body["data"][0]["value"].isNumber)
        assertEquals(34, body["data"][0]["value"].asInt())
    }

    @Test
    fun `product defaults copy identities and remain pinned after product edits`() {
        val model = services.models.publish(ModelPublishInput("meter", document))
        val template = services.writer.save(product, configured("0", model.id).copy(productId = null, enabled = false,
            components = listOf(ComponentConfiguration(key = "meter", instanceKey = "main", title = "Main", modelId = model.id),
                ComponentConfiguration(key = "meter", instanceKey = "aux", title = "Aux", modelId = model.id))))
        val copied = services.writer.applyProduct(device, ProductAssemblyInput("1", "0"))
        assertEquals(3, copied.interactions.size)
        assertNotEquals(template.configuration.components.first().id, copied.configuration.components.first().id)
        assertNotEquals(template.configuration.connections.single().id, copied.configuration.connections.single().id)
        assertNotEquals(template.configuration.properties.single().id, copied.configuration.properties.single().id)
        services.writer.save(product, template.configuration.copy(components = emptyList()))
        assertEquals(2, services.reader.get(device).configuration.components.size)
        assertFalse(copied.configuration.enabled)
    }

    @Test
    fun `published models are immutable and new versions retain old documents`() {
        val first = services.models.publish(ModelPublishInput("meter", document))
        val second = services.models.publish(ModelPublishInput("meter", document.replace("temperature", "heat")))
        assertEquals(2, second.version)
        assertNotEquals(first.id, second.id)
        assertThrows(Exception::class.java) { sql("UPDATE iot_model_document SET title='changed' WHERE id='${first.id}'") }
        assertEquals("temperature", ThingModels.parse(services.models.list().first { it.id == first.id }.document).interactions.single().key)
    }

    @Test
    fun `property rename and address changes retain historical identity`() {
        val view = saveDevice()
        val property = view.configuration.properties.single()
        val now = Instant.now()
        services.telemetry.append(view, requireNotNull(property.connectionId), listOf(PropertySample(requireNotNull(property.id), "temperature", 12, 120, "OK")), now.plusSeconds(5), 0)
        val model = services.models.publish(ModelPublishInput("meter", document.replace("temperature", "heat")))
        val changed = services.writer.save(device, view.configuration.copy(modelId = model.id,
            properties = listOf(property.copy(key = "heat", readAddress = "new-address"))))
        assertEquals(property.id, changed.configuration.properties.single().id)
        val history = services.queries.history(device, now.minusSeconds(2), now.plusSeconds(2), property.id, 10).single()
        assertEquals("temperature", history.sample.key)
        assertEquals(120, history.sample.rawValue)
    }

    @Test
    fun `quadratic calibration persists with property binding`() {
        val view = saveDevice()
        val changed = services.writer.save(device, view.configuration.copy(properties = view.configuration.properties.map {
            it.copy(readAddress = "temperature", writeAddress = null, quadratic = 0.005, scale = 1.0, offset = 0.0)
        }))
        assertEquals(0.005, changed.configuration.properties.single().quadratic)
        assertEquals(0.005, services.reader.get(device).configuration.properties.single().quadratic)
    }

    @Test
    fun `configuration conflict rolls back and foreign property identity is rejected`() {
        val view = saveDevice()
        val other = services.writer.save(second, view.configuration.copy(expectedRevision = "0", properties = view.configuration.properties.map { it.copy(id = null) }))
        assertThrows(ValidationException::class.java) { services.writer.save(device, view.configuration.copy(expectedRevision = "0")) }
        assertThrows(IllegalArgumentException::class.java) { services.writer.save(device, view.configuration.copy(properties = other.configuration.properties)) }
        assertEquals(view.revision, services.reader.get(device).revision)
    }

    @Test
    fun `shared connection changes invalidate other device revisions`() {
        val view = saveDevice()
        val other = services.writer.save(second, view.configuration.copy(expectedRevision = "0", properties = view.configuration.properties.map { it.copy(id = null) }))
        services.writer.save(device, view.configuration.copy(connections = view.configuration.connections.map { it.copy(intervalMillis = 8000) }))
        val refreshed = services.reader.get(second)
        assertNotEquals(other.revision, refreshed.revision)
        assertEquals(8000, refreshed.configuration.connections.single().intervalMillis)
    }

    @Test
    fun `stop discards in flight samples without validating obsolete driver`() {
        val view = saveDevice()
        val property = view.configuration.properties.single()
        services.writer.stop(device)
        services.telemetry.append(view, property.connectionId, listOf(PropertySample(requireNotNull(property.id), property.key, null, null, "CONNECTION_ERROR")), Instant.now(), 1)
        assertTrue(services.queries.latest(device).isEmpty())
        assertEquals("DISABLED", services.queries.status(device).single().state)
    }

    @Test
    fun `command request is idempotent including unknown outcomes`() = runBlocking {
        val view = saveDevice()
        val input = DeviceOperationInput("example-command", view.revision, "temperature", 25)
        assertEquals("SUCCEEDED", services.operations.execute(device, "WRITE", input).state)
        assertEquals("SUCCEEDED", services.operations.execute(device, "WRITE", input).state)
        assertEquals(1, services.client.writes)
        services.client.failWrite = true
        val unknown = input.copy(requestKey = "uncertain-command")
        assertEquals("UNKNOWN", services.operations.execute(device, "WRITE", unknown).state)
        assertEquals("UNKNOWN", services.operations.execute(device, "WRITE", unknown).state)
        assertEquals(2, services.client.writes)
        assertEquals(2, services.records.history(device).size)
    }

    @Test
    fun `background collector follows authorized persisted model links without a login session`() {
        services.context.tenant = 7
        val saved = saveDevice()
        services.context.tenant = null
        assertThrows(ValidationException::class.java) { services.reader.get(device) }
        val runtime = services.reader.runtimeView(services.telemetry.active().single())
        assertEquals(saved.revision, runtime.revision)
        assertEquals("temperature", services.reader.plan(runtime).model.properties.single().key)
    }

    @Test
    fun `tenant cannot load another tenant model or asset`() {
        services.context.tenant = 7
        val model = services.models.publish(ModelPublishInput("meter", document))
        sql("UPDATE iot_node SET tenant_id=7 WHERE source_type='iot_device'")
        services.context.tenant = 8
        assertTrue(services.models.list().isEmpty())
        assertThrows(ValidationException::class.java) { services.writer.save(product, configured("0", model.id).copy(enabled = false, productId = null)) }
        assertThrows(ValidationException::class.java) { services.reader.get(device) }
    }

    private fun saveDevice(): AssemblyView {
        val model = services.models.publish(ModelPublishInput("meter", document))
        return services.writer.save(device, configured("0", model.id))
    }

    private fun configured(revision: String, modelId: String) = AssemblyConfiguration(revision, modelId, "1",
        connections = listOf(ConnectionConfiguration("draft:main", "Example", "example", "example", "example://localhost")),
        properties = listOf(PropertyConfiguration(key = "temperature", connectionId = "draft:main", readAddress = "temperature", writeAddress = "temperature")), enabled = true)

    private fun sql(value: String) = services.source.connection.use { it.createStatement().use { statement -> statement.execute(value) } }
}
