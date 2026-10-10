package site.addzero.platform.lowcode.generator

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path

class LowcodeMetadataDatabaseConfigTest {
    @Test
    fun `resolves studio database configuration from environment`() {
        val config = LowcodeMetadataDatabaseConfig.fromEnvironment(
            mapOf(
                "METADATA_DB_JDBC_URL" to " jdbc:postgresql://localhost:5432/studio ",
                "METADATA_DB_USERNAME" to " studio_user ",
                "METADATA_DB_PASSWORD" to "studio_password",
                "METADATA_DB_SCHEMA" to " example_dev ",
            ),
        )

        assertEquals("jdbc:postgresql://localhost:5432/studio", config.jdbcUrl)
        assertEquals("studio_user", config.username)
        assertEquals("studio_password", config.password)
        assertEquals("example_dev", config.schema)
    }

    @Test
    fun `reports the missing studio database variable`() {
        val error = assertThrows(IllegalArgumentException::class.java) {
            LowcodeMetadataDatabaseConfig.fromEnvironment(emptyMap())
        }

        assertEquals("低代码源码构建需要环境变量 METADATA_DB_JDBC_URL", error.message)
    }

    @Test
    fun `独立元数据连接不解析未配置的业务数据库变量`(@TempDir directory: Path) {
        val local = directory.resolve("local.yaml")
        Files.writeString(local, "database:\n  url: ${'$'}{UNSET_BUSINESS_JDBC}\n")
        val config = LowcodeMetadataDatabaseConfig.fromConfiguration(local, mapOf(
            "METADATA_DB_JDBC_URL" to "jdbc:postgresql://localhost/metadata",
            "METADATA_DB_USERNAME" to "reader",
            "METADATA_DB_PASSWORD" to " secret ",
            "DB_JDBC_URL" to "jdbc:sqlite:desktop.db",
        ))
        assertEquals("jdbc:postgresql://localhost/metadata", config.jdbcUrl)
        assertEquals(" secret ", config.password)
        assertEquals("code_studio", config.schema)
    }

    @Test
    fun `拒绝用桌面 SQLite 作为元数据连接`() {
        assertThrows(IllegalArgumentException::class.java) {
            LowcodeMetadataDatabaseConfig.fromEnvironment(mapOf(
                "DB_JDBC_URL" to "jdbc:sqlite:desktop.db",
                "DB_USERNAME" to "", "DB_PASSWORD" to "",
            ))
        }
    }

    @Test
    fun `拒绝将不完整独立配置与业务连接混用`() {
        assertThrows(IllegalArgumentException::class.java) {
            LowcodeMetadataDatabaseConfig.fromEnvironment(mapOf(
                "METADATA_DB_JDBC_URL" to "jdbc:postgresql://localhost/metadata",
                "DB_USERNAME" to "business", "DB_PASSWORD" to "business",
            ))
        }
    }

    @Test
    fun `rejects unsafe studio database schema`() {
        val error = assertThrows(IllegalArgumentException::class.java) {
            LowcodeMetadataDatabaseConfig(
                jdbcUrl = "jdbc:postgresql://localhost:5432/studio",
                username = "studio_user",
                password = "studio_password",
                schema = "invalid-schema",
            )
        }

        assertEquals("低代码元数据数据库 Schema 不合法: invalid-schema", error.message)
    }
}
