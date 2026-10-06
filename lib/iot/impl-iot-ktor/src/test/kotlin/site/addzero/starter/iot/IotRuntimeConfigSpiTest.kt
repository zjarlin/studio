package site.addzero.starter.iot

import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.starter.database.DatabaseConfigSpi

class IotRuntimeConfigSpiTest {
    @Test
    fun `数据库可用时使用默认运行时参数`() {
        val config = ApplicationConfigIotRuntimeConfigSpi(
            MapApplicationConfig(),
            StubDatabaseConfigSpi(database = testDatabaseConfig()),
            FakeIotRuntimeEnvironment(),
        )

        assertEquals(true, config.collectionEnabled)
        assertEquals(true, config.pushIngestionEnabled)
        assertEquals(1_000, config.collectionRetryDelayMillis)
        assertEquals(true, config.simulatorEnabled)
        assertEquals(5_000, config.simulatorReapIntervalMillis)
        assertEquals("socat", config.simulatorSerialBridgeExecutable)
    }

    @Test
    fun `显式配置覆盖默认运行时参数`() {
        val applicationConfig = MapApplicationConfig(
            "app.collection.enabled" to "false",
            "app.collection.retryDelayMillis" to "2500",
            "app.simulator.enabled" to "false",
            "app.simulator.reapIntervalMillis" to "7500",
            "app.simulator.serialBridge" to "/opt/serial-bridge",
        )
        val config = ApplicationConfigIotRuntimeConfigSpi(
            applicationConfig,
            StubDatabaseConfigSpi(database = testDatabaseConfig()),
            FakeIotRuntimeEnvironment(),
        )

        assertEquals(false, config.collectionEnabled)
        assertEquals(2_500, config.collectionRetryDelayMillis)
        assertEquals(false, config.simulatorEnabled)
        assertEquals(7_500, config.simulatorReapIntervalMillis)
        assertEquals("/opt/serial-bridge", config.simulatorSerialBridgeExecutable)
    }

    @Test
    fun `轮询关闭时推送接入仍独立启用`() {
        val config = ApplicationConfigIotRuntimeConfigSpi(
            MapApplicationConfig("app.collection.enabled" to "false"),
            StubDatabaseConfigSpi(database = testDatabaseConfig()),
            FakeIotRuntimeEnvironment(mapOf("IOT_COLLECTION_ENABLED" to "false")),
        )

        assertEquals(false, config.collectionEnabled)
        assertEquals(true, config.pushIngestionEnabled)
    }

    @Test
    fun `推送接入可单独关闭`() {
        val config = ApplicationConfigIotRuntimeConfigSpi(
            MapApplicationConfig(),
            StubDatabaseConfigSpi(database = testDatabaseConfig()),
            FakeIotRuntimeEnvironment(mapOf("IOT_PUSH_INGESTION_ENABLED" to "false")),
        )

        assertEquals(false, config.pushIngestionEnabled)
    }

    @Test
    fun `数据库不可用时生命周期关闭`() {
        val config = ApplicationConfigIotRuntimeConfigSpi(
            MapApplicationConfig(),
            StubDatabaseConfigSpi(database = null),
            FakeIotRuntimeEnvironment(),
        )

        assertEquals(false, config.collectionEnabled)
        assertEquals(false, config.pushIngestionEnabled)
        assertEquals(false, config.simulatorEnabled)
    }

    @Test
    fun `环境变量无需修改宿主配置即可覆盖默认值`() {
        val config = ApplicationConfigIotRuntimeConfigSpi(
            MapApplicationConfig(),
            StubDatabaseConfigSpi(database = testDatabaseConfig()),
            FakeIotRuntimeEnvironment(mapOf(
                "IOT_COLLECTION_ENABLED" to "false",
                "IOT_COLLECTION_RETRY_DELAY_MILLIS" to "3000",
                "IOT_SIMULATOR_ENABLED" to "false",
                "IOT_SIMULATOR_REAP_INTERVAL_MILLIS" to "9000",
                "IOT_SIMULATOR_SERIAL_BRIDGE" to "/usr/local/bin/socat",
            )),
        )

        assertEquals(false, config.collectionEnabled)
        assertEquals(3_000, config.collectionRetryDelayMillis)
        assertEquals(false, config.simulatorEnabled)
        assertEquals(9_000, config.simulatorReapIntervalMillis)
        assertEquals("/usr/local/bin/socat", config.simulatorSerialBridgeExecutable)
    }

    @Test
    fun `环境变量优先于显式配置`() {
        val applicationConfig = MapApplicationConfig(
            "app.collection.enabled" to "true",
            "app.collection.retryDelayMillis" to "2500",
        )
        val config = ApplicationConfigIotRuntimeConfigSpi(
            applicationConfig,
            StubDatabaseConfigSpi(database = testDatabaseConfig()),
            FakeIotRuntimeEnvironment(mapOf(
                "IOT_COLLECTION_ENABLED" to "false",
                "IOT_COLLECTION_RETRY_DELAY_MILLIS" to "3500",
            )),
        )

        assertEquals(false, config.collectionEnabled)
        assertEquals(3_500, config.collectionRetryDelayMillis)
    }
}

private class FakeIotRuntimeEnvironment(
    private val values: Map<String, String> = emptyMap(),
) : IotRuntimeEnvironment {
    override fun value(name: String): String? = values[name]
}

private class StubDatabaseConfigSpi(
    override val database: DatabaseConfig?,
) : DatabaseConfigSpi {
    override val configurationPath: String = "test.database"
}

private fun testDatabaseConfig() = DatabaseConfig(
    jdbcUrl = "jdbc:postgresql://localhost:5432/test",
    username = "test",
    password = "test",
    driverClassName = "org.postgresql.Driver",
)
