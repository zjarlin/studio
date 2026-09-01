package site.addzero.starter.database

import io.ktor.server.config.MapApplicationConfig
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class DatabaseConfigPathTest {
    @Test
    fun `普通应用默认使用应用数据库命名空间`() {
        assertEquals(DEFAULT_DATABASE_CONFIG_PATH, MapApplicationConfig().databaseConfigPath())
    }

    @Test
    fun `控制面宿主可以选择独立数据库命名空间`() {
        val config = MapApplicationConfig(DATABASE_CONFIG_PATH_PROPERTY to "app.studio.database.")

        assertEquals("app.studio.database", config.databaseConfigPath())
    }

    @Test
    fun `拒绝空的数据库配置路径`() {
        val config = MapApplicationConfig(DATABASE_CONFIG_PATH_PROPERTY to "  ")

        assertThrows(IllegalArgumentException::class.java) {
            config.databaseConfigPath()
        }
    }
}
