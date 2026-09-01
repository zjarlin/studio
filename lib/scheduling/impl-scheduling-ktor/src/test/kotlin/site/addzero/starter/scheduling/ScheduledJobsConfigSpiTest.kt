package site.addzero.starter.scheduling

import dev.inmo.krontab.createSimpleScheduler
import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Test
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.starter.database.DatabaseConfigSpi

class ScheduledJobsConfigSpiTest {
    @Test
    fun `Krontab 接受约定文件的默认调度表达式`() {
        val scheduler = createSimpleScheduler("0 0 0 * * * 480o")

        assertNotNull(scheduler)
    }

    @Test
    fun `定时任务同时需要数据库能力和显式开关`() {
        val applicationConfig = MapApplicationConfig("app.scheduledJobs.enabled" to "true")
        val withoutDatabase = ApplicationConfigScheduledJobsConfigSpi(
            applicationConfig,
            StubDatabaseConfigSpi(database = null),
        )
        val withDatabase = ApplicationConfigScheduledJobsConfigSpi(
            applicationConfig,
            StubDatabaseConfigSpi(database = testDatabaseConfig()),
        )

        assertEquals(false, withoutDatabase.enabled)
        assertEquals(true, withDatabase.enabled)
    }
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
