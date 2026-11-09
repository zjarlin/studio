package site.addzero.biz.iot.assembly

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import org.junit.jupiter.api.*
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import java.sql.DriverManager
import java.util.UUID

/** 组件库集成测试：组件 = 协议 + 物模型，装配只提交组件引用，键与标题由组件库派生。 */
@EnabledIfEnvironmentVariable(named = "IOT_TEST_JDBC_URL", matches = ".+")
class ComponentCatalogIntegrationTest {
    private val schema = "catalog_" + UUID.randomUUID().toString().replace("-", "")
    private lateinit var services: AssemblyTestServices
    private val document =
        """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Example meter","properties":{"temperature":{"type":"number","readOnly":false}}}"""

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
            connectionInitSql = "SET search_path TO ${this@ComponentCatalogIntegrationTest.schema}"
        }))
        sql("CREATE TABLE iot_device(id bigint primary key,deleted int default 0,product_id bigint); CREATE TABLE iot_product(id bigint primary key,deleted int default 0)")
        sql("CREATE TABLE iot_device_data(id bigint,device_id bigint,attribute_key text,attribute_value text,upload_time timestamp,create_time timestamp)")
        sql("CREATE TABLE iot_import_note(source_type text,source_id bigint,reason text,document jsonb)")
        for (file in listOf(
            "V20260915_180000__iot_aggregate_foundation.sql", "V20260915_183000__iot_aggregate_history.sql",
            "V20260915_186000__iot_product_relation_projection.sql", "V20260917_120000__iot_interaction_binding_quadratic.sql",
            "V20260922_100000__iot_snowflake_graph_unification.sql", "V20261104_160000__component_protocol_template.sql",
            "V20261107_180000__assembly_core_protocol.sql", "V20261108_140000__iot_component_catalog.sql",
        )) sql(requireNotNull(javaClass.getResourceAsStream("/db/migration/$file")).bufferedReader().use { it.readText() })
        sql("""INSERT INTO iot_product(id) VALUES(1); INSERT INTO iot_device(id) VALUES(2);
            INSERT INTO iot_node(id,kind,source_type,source_id) VALUES(1001,'PRODUCT','iot_product',1),(1002,'DEVICE','iot_device',2);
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
    fun `组件标识与标题由协议和物模型派生不需要用户起名`() {
        val model = services.models.publish(ModelPublishInput("meter", document))
        val saved = services.catalog.save(ComponentCatalogInput(
            modelId = model.id,
            protocol = AssemblyProtocolConfiguration("example", "example",
                listOf(ProtocolPointConfiguration("temperature", readAddress = "temperature"))),
        ))
        assertEquals("example-meter", saved.key)
        assertEquals("Example meter", saved.title)
        assertEquals(model.id, saved.modelId)
        assertEquals(listOf(saved.id), services.catalog.list().map { it.id })
    }

    @Test
    fun `设备装配只勾选组件同一组件多个实例自动编号`() {
        val model = services.models.publish(ModelPublishInput("meter", document))
        val entry = services.catalog.save(ComponentCatalogInput(
            modelId = model.id,
            protocol = AssemblyProtocolConfiguration("example", "example",
                listOf(ProtocolPointConfiguration("temperature", readAddress = "temperature"))),
        ))
        val device = AssemblyOwner(AssemblyKind.DEVICE, "2")
        val view = services.writer.save(device, AssemblyConfiguration("0", modelId = model.id,
            connections = listOf(ConnectionConfiguration("draft:main", "现场", "example", "example", "example://device")),
            components = listOf(
                ComponentConfiguration(catalogId = entry.id, key = "", instanceKey = "", title = "", modelId = "", connectionId = "draft:main"),
                ComponentConfiguration(catalogId = entry.id, key = "", instanceKey = "", title = "", modelId = "", connectionId = "draft:main"),
            ),
        ))
        assertEquals(listOf("instance1", "instance2"), view.configuration.components.map { it.instanceKey })
        assertEquals(setOf("example-meter"), view.configuration.components.map { it.key }.toSet())
        assertEquals("Example meter", view.configuration.components.first().title)
        assertEquals(
            setOf("temperature", "example-meter.instance1.temperature", "example-meter.instance2.temperature"),
            view.configuration.properties.map { it.key }.toSet(),
        )
    }

    @Test
    fun `组件被引用时不能删除`() {
        val model = services.models.publish(ModelPublishInput("meter", document))
        val entry = services.catalog.save(ComponentCatalogInput(
            modelId = model.id,
            protocol = AssemblyProtocolConfiguration("example", "example",
                listOf(ProtocolPointConfiguration("temperature", readAddress = "temperature"))),
        ))
        val device = AssemblyOwner(AssemblyKind.DEVICE, "2")
        services.writer.save(device, AssemblyConfiguration("0", modelId = model.id,
            connections = listOf(ConnectionConfiguration("draft:main", "现场", "example", "example", "example://device")),
            components = listOf(ComponentConfiguration(catalogId = entry.id, key = "", instanceKey = "", title = "", modelId = "", connectionId = "draft:main")),
        ))
        assertThrows(site.addzero.platform.core.ValidationException::class.java) { services.catalog.delete(entry.id) }
    }

    private fun sql(value: String) = services.database.read { it.createStatement().use { statement -> statement.execute(value) } }
}
