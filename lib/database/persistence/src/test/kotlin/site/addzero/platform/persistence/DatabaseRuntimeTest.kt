package site.addzero.platform.persistence

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test

class DatabaseRuntimeTest {
    @Test
    fun `PostgreSQL 连接归还后恢复应用 schema`() {
        val jdbcUrl = System.getenv("DB_JDBC_URL")
        val username = System.getenv("DB_USERNAME")
        val password = System.getenv("DB_PASSWORD")
        assumeTrue(!jdbcUrl.isNullOrBlank(), "未配置 PostgreSQL 集成测试数据源")
        assumeTrue(!username.isNullOrBlank(), "未配置 PostgreSQL 集成测试用户")
        assumeTrue(password != null, "未配置 PostgreSQL 集成测试密码")

        val config = DatabaseConfig(
            jdbcUrl = jdbcUrl,
            username = username,
            password = password,
            driverClassName = "org.postgresql.Driver",
            maximumPoolSize = 1,
            minimumIdle = 0,
            migrationsEnabled = false,
        )
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            dataSource.connection.use { connection -> connection.schema = "pg_catalog" }

            val reusedSchema = dataSource.connection.use { connection -> connection.schema }
            assertEquals("public", reusedSchema)
        }
    }
}
