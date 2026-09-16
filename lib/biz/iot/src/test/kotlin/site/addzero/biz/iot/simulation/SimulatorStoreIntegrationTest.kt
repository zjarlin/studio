package site.addzero.biz.iot.simulation

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import org.junit.jupiter.api.*
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.AssemblyTestContext
import site.addzero.iot.simulation.*
import site.addzero.platform.core.ValidationException
import java.sql.DriverManager
import java.util.UUID

@EnabledIfEnvironmentVariable(named = "IOT_TEST_JDBC_URL", matches = ".+")
class SimulatorStoreIntegrationTest {
    private val schema = "simulator_" + UUID.randomUUID().toString().replace("-", "")
    private lateinit var source: HikariDataSource
    private val context = AssemblyTestContext(1)
    private lateinit var store: SimulatorStore
    private val config = SimulationConfiguration("s7", listOf(SimulationPoint("red", "%Q0.1:BOOL", false, name = "红灯", description = "故障")))
    @BeforeEach
    fun prepare() {
        DriverManager.getConnection(System.getenv("IOT_TEST_JDBC_URL"), System.getenv("IOT_TEST_DB_USER"), System.getenv("IOT_TEST_DB_PASSWORD") ?: "").use {
            it.createStatement().use { statement -> statement.execute("CREATE SCHEMA $schema") }
        }
        source = HikariDataSource(HikariConfig().apply {
            jdbcUrl = System.getenv("IOT_TEST_JDBC_URL"); username = System.getenv("IOT_TEST_DB_USER"); password = System.getenv("IOT_TEST_DB_PASSWORD") ?: ""
            connectionInitSql = "SET search_path TO ${this@SimulatorStoreIntegrationTest.schema}"; maximumPoolSize = 2
        })
        sql("CREATE TABLE iot_node(id uuid primary key); CREATE TABLE iot_connection(id uuid primary key)")
        sql(requireNotNull(javaClass.getResourceAsStream("/db/migration/V20260916_110000__independent_device_simulator.sql")).bufferedReader().use { it.readText() })
        sql("INSERT INTO iot_simulator(id,name,tenant_id) VALUES(1,'Example',1),(2,'Other tenant',2)")
        store = SimulatorStore(AssemblyDatabase(source, context))
    }
    @AfterEach
    fun cleanup() { if (::source.isInitialized) { sql("DROP SCHEMA $schema CASCADE"); source.close() } }
    @Test
    fun `独立配置持久保存含义类型和初始值且拒绝旧版本覆盖`() {
        org.junit.jupiter.api.Assertions.assertNull(store.configuration(1).configuration)
        val saved = store.save(1, SimulatorConfigurationInput("0", config))
        assertEquals("1", saved.revision)
        assertEquals(config, store.configuration(1).configuration)
        assertThrows(IllegalArgumentException::class.java) { store.save(1, SimulatorConfigurationInput("0", config)) }
    }
    @Test
    fun `运行中禁止改配删除且跨实例不能重复启动`() {
        store.save(1, SimulatorConfigurationInput("0", config))
        val run = store.start(1, "1", config, "s7:cotp://127.0.0.1:1234")
        assertThrows(IllegalArgumentException::class.java) { store.save(1, SimulatorConfigurationInput("1", config)) }
        assertThrows(IllegalArgumentException::class.java) { store.requireStopped(listOf(1)) }
        val other = SimulatorStore(AssemblyDatabase(source, context))
        assertThrows(IllegalArgumentException::class.java) { other.start(1, "1", config, "s7:cotp://127.0.0.1:1235") }
        store.record(run, "CLIENT_WRITE", mapOf("value" to 42L))
        val value = (store.history(1).single().payload as Map<*, *>)["value"]
        assertTrue(value is Number)
        store.stop(run)
        store.requireStopped(listOf(1))
        assertEquals("2", store.save(1, SimulatorConfigurationInput("1", config)).revision)
    }
    @Test
    fun `其他租户不得读取配置历史或启动实例`() {
        assertThrows(ValidationException::class.java) { store.configuration(2) }
        assertThrows(ValidationException::class.java) { store.history(2) }
        assertThrows(ValidationException::class.java) { store.start(2, "0", config, "example") }
        assertThrows(ValidationException::class.java) { store.requireStopped(listOf(2)) }
    }
    private fun sql(value: String) = source.connection.use { it.createStatement().use { statement -> statement.execute(value) } }
}
