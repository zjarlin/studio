package site.addzero.platform.persistence

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class DatabaseConfigTest {
    @Test
    fun `默认 schema 与已有数据库兼容`() {
        assertEquals("public", databaseConfig(maximumPoolSize = 1).schema)
    }

    @Test
    fun `默认空闲连接数为二且不超过最大池大小`() {
        assertEquals(2, databaseConfig(maximumPoolSize = 20).minimumIdle)
        assertEquals(1, databaseConfig(maximumPoolSize = 1).minimumIdle)
    }

    @Test
    fun `空闲连接数不能超过最大池大小`() {
        val error = assertThrows(IllegalArgumentException::class.java) {
            databaseConfig(maximumPoolSize = 1, minimumIdle = 2)
        }

        assertEquals(
            "数据库连接池 minimumIdle 必须在 0 到 maximumPoolSize 之间",
            error.message,
        )
    }

    @Test
    fun `最大池大小必须为正数`() {
        val error = assertThrows(IllegalArgumentException::class.java) {
            databaseConfig(maximumPoolSize = 0)
        }

        assertEquals("数据库连接池 maximumPoolSize 必须大于 0", error.message)
    }
}

private fun databaseConfig(
    maximumPoolSize: Int,
    minimumIdle: Int = minOf(DatabaseConfig.DEFAULT_MINIMUM_IDLE, maximumPoolSize),
): DatabaseConfig = DatabaseConfig(
    jdbcUrl = "jdbc:postgresql://localhost:5432/application_test",
    username = "postgres",
    password = "postgres",
    driverClassName = "org.postgresql.Driver",
    maximumPoolSize = maximumPoolSize,
    minimumIdle = minimumIdle,
)
