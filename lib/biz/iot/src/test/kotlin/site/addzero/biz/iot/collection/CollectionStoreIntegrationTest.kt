package site.addzero.biz.iot.collection

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import site.addzero.iot.polling.PointReading
import site.addzero.iot.polling.DeviceReader
import site.addzero.iot.polling.ReadConfiguration
import site.addzero.iot.polling.ReadProtocol
import site.addzero.biz.iot.driver.binding.generated.entity.*
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.platformObjectMapper
import java.time.Instant
import java.util.UUID

@EnabledIfEnvironmentVariable(named = "IOT_TEST_JDBC_URL", matches = ".+")
class CollectionStoreIntegrationTest {
    private lateinit var source: HikariDataSource
    private lateinit var store: CollectionStore
    private val mapper = platformObjectMapper()
    private val testSchema = "collection_" + UUID.randomUUID().toString().replace("-", "")
    private val configuration = """{"transport":"POLLING","connectionString":"modbus-tcp://127.0.0.1:502","points":[{"identifier":"temperature","address":"holding-register:1:INT"}]}"""

    @BeforeEach
    fun prepare() {
        java.sql.DriverManager.getConnection(System.getenv("IOT_TEST_JDBC_URL"),
            System.getenv("IOT_TEST_DB_USER") ?: "collection_test", System.getenv("IOT_TEST_DB_PASSWORD") ?: "").use {
            it.createStatement().use { statement -> statement.execute("CREATE SCHEMA $testSchema") }
        }
        source = HikariDataSource(HikariConfig().apply {
            jdbcUrl = System.getenv("IOT_TEST_JDBC_URL")
            username = System.getenv("IOT_TEST_DB_USER") ?: "collection_test"
            password = System.getenv("IOT_TEST_DB_PASSWORD") ?: ""
            maximumPoolSize = 4
            connectionInitSql = "SET search_path TO $testSchema"
        })
        sql("CREATE TABLE iot_device (id BIGINT PRIMARY KEY, status INTEGER NOT NULL DEFAULT 1, deleted INTEGER NOT NULL DEFAULT 0)")
        for (migration in listOf("V20260824_164100__iot_driver_bindings.sql", "V20260824_174300__allow_driverless_connection_bindings.sql", "V20260915_100000__device_collection_timeseries.sql")) {
            val text = requireNotNull(javaClass.getResourceAsStream("/db/migration/$migration")).bufferedReader().use { it.readText() }
            sql(text)
        }
        sql("INSERT INTO iot_device(id) VALUES(1)")
        source.connection.use { connection ->
            connection.prepareStatement("INSERT INTO iot_driver_binding(id,create_time,tenant_id,owner_node_id,configuration) VALUES(11,now(),7,1,?::jsonb)").use {
                it.setString(1, configuration)
                it.executeUpdate()
            }
        }
        store = CollectionStore(source, mapper)
    }

    @AfterEach
    fun cleanup() {
        if (::source.isInitialized) {
            sql("DROP SCHEMA $testSchema CASCADE")
            source.close()
        }
    }

    @Test
    fun `persists raw and scaled values in time partition and enforces tenant queries`() {
        val binding = store.dueBindings().single()
        val now = Instant.now()
        store.append(binding, CollectionBatch(now, listOf(PointReading("temperature", 123.4, 1234, "OK")), now.plusSeconds(5)))
        assertTrue(store.dueBindings().isEmpty())
        val query = query(7)
        val sample = query.history(11, now.minusSeconds(1), now.plusSeconds(1), 10).single()
        assertEquals(123.4, sample.value!!.doubleValue())
        assertEquals(1234, sample.rawValue!!.intValue())
        assertEquals("RUNNING", query.status(11).state)
        assertThrows(ValidationException::class.java) { query(8).history(11, now.minusSeconds(1), now.plusSeconds(1), 10) }
        assertThrows(ValidationException::class.java) { query.history(11, now.minusSeconds(32 * 86400), now, 10) }
        source.connection.use { connection ->
            connection.createStatement().executeQuery("SELECT tableoid::regclass::text FROM iot_telemetry").use {
                assertTrue(it.next())
                assertTrue(it.getString(1).contains("iot_telemetry_"))
            }
        }
    }

    @Test
    fun `disabled or revised bindings reject in flight samples`() {
        val binding = store.dueBindings().single()
        val now = Instant.now()
        val batch = CollectionBatch(now, listOf(PointReading("temperature", 1, 1, "OK")), now.plusSeconds(5))
        sql("UPDATE iot_driver_binding SET status=0 WHERE id=11")
        store.append(binding, batch)
        assertEquals("DISABLED", query(7).status(11).state)
        assertTrue(query(7).history(11, now.minusSeconds(1), now.plusSeconds(1), 10).isEmpty())
        sql("UPDATE iot_driver_binding SET status=1,configuration=configuration || '{\"intervalMillis\":10000}'::jsonb WHERE id=11")
        store.append(binding, batch)
        assertEquals("WAITING", query(7).status(11).state)
        assertTrue(query(7).history(11, now.minusSeconds(1), now.plusSeconds(1), 10).isEmpty())
    }

    @Test
    fun `an invalid connection can still be stopped`() {
        val reader = object : DeviceReader {
            override fun protocols(): List<ReadProtocol> = emptyList()
            override fun validate(configuration: ReadConfiguration) { error("driver unavailable") }
            override suspend fun read(configuration: ReadConfiguration): List<PointReading> = error("must not read")
        }
        val validator = PollingBindingValidator(reader, source)
        val disabled = IotDriverBinding {
            status = 0
            this.configuration = mapper.readTree("""{"transport":"POLLING"}""")
        }
        assertDoesNotThrow { validator.validate(disabled) }
    }

    @Test
    fun `failed batches keep explicit quality and transaction failure rolls back history and checkpoint`() {
        val binding = store.dueBindings().single()
        val now = Instant.now()
        val failed = PointReading("temperature", null, null, "NOT_FOUND", "点位不存在")
        store.append(binding, CollectionBatch(now, listOf(failed), now.plusSeconds(5), "点位不存在"))
        assertEquals("ERROR", query(7).status(11).state)
        assertNull(query(7).history(11, now.minusSeconds(1), now.plusSeconds(1), 10).single().value)
        assertThrows(Exception::class.java) {
            store.append(binding, CollectionBatch(now.plusMillis(1), listOf(failed, failed), now.plusSeconds(10)))
        }
        assertEquals(1, query(7).history(11, now.minusSeconds(1), now.plusSeconds(1), 10).size)
        assertEquals(now.toEpochMilli(), query(7).status(11).lastAttemptAt!!.toEpochMilli())
    }

    private fun sql(text: String) = source.connection.use { it.createStatement().use { statement -> statement.execute(text) } }

    private fun query(tenant: Long) = CollectionQueryService(source, mapper, object : CallContextProvider {
        override val current = CallContext(null, tenant)
        override suspend fun <T> withCallContext(principal: LoginPrincipal?, visitTenantId: Long?, block: suspend () -> T): T = block()
    })
}
