package site.addzero.platform.persistence

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.sql.Connection
import java.sql.DriverManager
import java.util.UUID

class DatabaseRuntimeTest {
    @Test
    fun `PostgreSQL 连接归还后恢复应用 schema`() {
        val config = postgresTestConfig()
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            dataSource.connection.use { connection -> connection.schema = "pg_catalog" }

            val reusedSchema = dataSource.connection.use { connection -> connection.schema }
            assertEquals("public", reusedSchema)
        }
    }

    @Test
    fun `PostgreSQL 连字符 schema 隔离迁移和应用读写并在连接归还后恢复`() {
        val schema = "application-test-${UUID.randomUUID()}"
        val config = postgresTestConfig(schema)
        DriverManager.getConnection(config.jdbcUrl, config.username, config.password).use { control ->
            control.schema = "public"
            control.createStatement().use { statement ->
                statement.execute("CREATE TABLE persistence_schema_probe (marker VARCHAR(30) PRIMARY KEY)")
                statement.execute("INSERT INTO persistence_schema_probe VALUES ('public-sentinel')")
            }
            try {
                verifySchemaIsolation(config)
                assertEquals("public-sentinel", readProbeMarker(control))
                assertFalse(hasTable(control, "public", "flyway_schema_history"))
            } finally {
                control.createStatement().use { statement ->
                    val quotedSchema = statement.enquoteIdentifier(schema, true)
                    statement.execute("DROP SCHEMA IF EXISTS $quotedSchema CASCADE")
                    statement.execute("DROP TABLE persistence_schema_probe")
                }
            }
        }
    }
}

private fun verifySchemaIsolation(config: DatabaseConfig) {
    val migrationConfig = config.copy(maximumPoolSize = 2)
    DatabaseRuntime.createDataSource(migrationConfig).use { dataSource ->
        DatabaseRuntime.migrate(dataSource, migrationConfig)
    }
    DatabaseRuntime.createDataSource(config).use { dataSource ->
        dataSource.connection.use { connection ->
            assertEquals(config.schema, connection.schema)
            assertEquals("migration", readProbeMarker(connection))
            assertTrue(hasTable(connection, config.schema, "flyway_schema_history"))
            connection.createStatement().use { statement ->
                assertEquals(1, statement.executeUpdate("UPDATE persistence_schema_probe SET marker = 'application'"))
            }
            connection.schema = "public"
        }
        dataSource.connection.use { connection ->
            assertEquals(config.schema, connection.schema)
            assertEquals("application", readProbeMarker(connection))
        }
    }
}

private fun readProbeMarker(connection: Connection): String = connection.createStatement().use { statement ->
    statement.executeQuery("SELECT marker FROM persistence_schema_probe").use { result ->
        assertTrue(result.next())
        val marker = result.getString(1)
        assertFalse(result.next())
        marker
    }
}

private fun hasTable(connection: Connection, schema: String, name: String): Boolean =
    connection.metaData.getTables(null, schema, name, arrayOf("TABLE")).use { tables -> tables.next() }

private fun postgresTestConfig(schema: String = DatabaseConfig.DEFAULT_SCHEMA): DatabaseConfig {
    val jdbcUrl = System.getenv("PERSISTENCE_TEST_DB_JDBC_URL")
    val username = System.getenv("PERSISTENCE_TEST_DB_USERNAME")
    val password = System.getenv("PERSISTENCE_TEST_DB_PASSWORD")
    assumeTrue(!jdbcUrl.isNullOrBlank(), "未配置隔离 PostgreSQL 集成测试数据源")
    assumeTrue(!username.isNullOrBlank(), "未配置 PostgreSQL 集成测试用户")
    assumeTrue(password != null, "未配置 PostgreSQL 集成测试密码")

    return DatabaseConfig(
        jdbcUrl = jdbcUrl,
        username = username,
        password = password,
        driverClassName = "org.postgresql.Driver",
        maximumPoolSize = 1,
        minimumIdle = 0,
        migrationLocations = listOf("classpath:db/schema-regression"),
        schema = schema,
    )
}
