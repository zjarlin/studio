package site.addzero.starter.database

import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class DatabaseConfigSpiTest {
    @Test
    fun `缺少 jdbc 地址时数据库 starter 不启用`() {
        val config = ApplicationConfigDatabaseConfigSpi(MapApplicationConfig())

        assertEquals(false, config.enabled)
        assertNull(config.database)
    }

    @Test
    fun `从 Ktor 配置映射 PostgreSQL 数据源`() {
        val config = ApplicationConfigDatabaseConfigSpi(
            MapApplicationConfig(
                "app.database.jdbcUrl" to "jdbc:postgresql://localhost:5432/application_test",
                "app.database.username" to "postgres",
                "app.database.password" to "postgres",
                "app.database.maximumPoolSize" to "8",
            ),
        )

        assertEquals("org.postgresql.Driver", config.database?.driverClassName)
        assertEquals(8, config.database?.maximumPoolSize)
        assertEquals("public", config.database?.schema)
        assertEquals(true, config.database?.migrationsEnabled)
        assertEquals(true, config.database?.migrationValidateOnMigrate)
        assertEquals(false, config.database?.migrationIgnoreMissing)
        assertEquals(false, config.database?.migrationOutOfOrder)
    }

    @Test
    fun `可以通过应用配置禁用数据库迁移`() {
        val config = ApplicationConfigDatabaseConfigSpi(
            MapApplicationConfig(
                "app.database.jdbcUrl" to "jdbc:postgresql://localhost:5432/application_test",
                "app.database.username" to "postgres",
                "app.database.password" to "postgres",
                "app.database.migrationsEnabled" to "false",
                "app.database.migrationValidateOnMigrate" to "false",
                "app.database.migrationIgnoreMissing" to "true",
                "app.database.migrationOutOfOrder" to "true",
            ),
        )

        assertEquals(false, config.database?.migrationsEnabled)
        assertEquals(false, config.database?.migrationValidateOnMigrate)
        assertEquals(true, config.database?.migrationIgnoreMissing)
        assertEquals(true, config.database?.migrationOutOfOrder)
    }

    @Test
    fun `宿主可以选择独立的数据库配置命名空间`() {
        val applicationConfig = MapApplicationConfig(
            "app.databaseConfig.path" to "app.studio.database",
            "app.studio.database.jdbcUrl" to "jdbc:postgresql://localhost:5432/studio_control",
            "app.studio.database.username" to "studio_user",
            "app.studio.database.password" to "studio_password",
            "app.studio.database.schema" to "application-name",
            "app.database.jdbcUrl" to "jdbc:postgresql://localhost:5432/generated_application",
            "app.database.username" to "application_user",
            "app.database.password" to "application_password",
        )

        val studio = ApplicationConfigDatabaseConfigSpi(applicationConfig)
        val generatedApplicationConfig = MapApplicationConfig(
            "app.database.jdbcUrl" to "jdbc:postgresql://localhost:5432/generated_application",
            "app.database.username" to "application_user",
            "app.database.password" to "application_password",
        )
        val generatedApplication = ApplicationConfigDatabaseConfigSpi(generatedApplicationConfig)

        assertEquals("app.studio.database", studio.configurationPath)
        assertEquals("jdbc:postgresql://localhost:5432/studio_control", studio.database?.jdbcUrl)
        assertEquals("application-name", studio.database?.schema)
        assertEquals("app.database", generatedApplication.configurationPath)
        assertEquals("jdbc:postgresql://localhost:5432/generated_application", generatedApplication.database?.jdbcUrl)
        assertEquals("public", generatedApplication.database?.schema)
    }

    @Test
    fun `从 Ktor 配置映射 SQLite 数据源`() {
        val config = ApplicationConfigDatabaseConfigSpi(
            MapApplicationConfig(
                "app.database.jdbcUrl" to "jdbc:sqlite:/tmp/application.db",
                "app.database.username" to "",
                "app.database.password" to "",
            ),
        )

        assertEquals("org.sqlite.JDBC", config.database?.driverClassName)
        assertEquals("jdbc:sqlite:/tmp/application.db", config.database?.jdbcUrl)
        assertEquals(listOf("classpath:db/migration-sqlite"), config.database?.migrationLocations)
    }

    @Test
    fun `宿主可以显式选择方言迁移目录`() {
        val properties = MapApplicationConfig("app.database.jdbcUrl" to "jdbc:sqlite:/tmp/application.db")
        properties.put("app.database.migrationLocations", listOf("classpath:db/custom-sqlite"))
        val config = ApplicationConfigDatabaseConfigSpi(properties)
        assertEquals(listOf("classpath:db/custom-sqlite"), config.database?.migrationLocations)
    }

    @Test
    fun `PostgreSQL schema 保留宿主配置的应用名`() {
        val config = ApplicationConfigDatabaseConfigSpi(
            MapApplicationConfig(
                "app.database.jdbcUrl" to "jdbc:postgresql://localhost:5432/applications",
                "app.database.username" to "postgres",
                "app.database.password" to "postgres",
                "app.database.schema" to "application-name",
            ),
        )

        assertEquals("application-name", config.database?.schema)
    }
}
