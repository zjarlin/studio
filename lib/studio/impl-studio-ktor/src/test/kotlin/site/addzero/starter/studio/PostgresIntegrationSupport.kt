package site.addzero.starter.studio

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import org.junit.jupiter.api.Assumptions.assumeTrue
import site.addzero.platform.lowcode.generator.GenerationTargetSymbols
import site.addzero.studio.runtime.GenerationTargetProfile
import site.addzero.studio.runtime.METADATA_CONTRIBUTOR_FORMAT_VERSION
import site.addzero.studio.server.DEFAULT_STUDIO_SCHEMA

internal fun postgresIntegrationDataSource(): HikariDataSource {
    val jdbcUrl = System.getenv("CODE_STUDIO_TEST_DB_JDBC_URL")
    val username = System.getenv("CODE_STUDIO_TEST_DB_USERNAME")
    val password = System.getenv("CODE_STUDIO_TEST_DB_PASSWORD")
    assumeTrue(!jdbcUrl.isNullOrBlank(), "未配置 PostgreSQL 集成测试数据源")
    assumeTrue(!username.isNullOrBlank(), "未配置 PostgreSQL 集成测试用户")
    assumeTrue(password != null, "未配置 PostgreSQL 集成测试密码")
    return HikariDataSource(HikariConfig().apply {
        this.jdbcUrl = jdbcUrl
        this.username = username
        this.password = password
        maximumPoolSize = 2
        minimumIdle = 0
    })
}

internal fun integrationTargetProfile(): GenerationTargetProfile = GenerationTargetProfile(
    id = "lowcode-platform-integration-test",
    symbols = GenerationTargetSymbols.keys.associateWith { key ->
        "integration.runtime.${key.replace(Regex("[^A-Za-z0-9_]"), "_")}"
    },
)

internal fun HikariDataSource.registerContributor(contributorId: String) {
    connection.use { connection ->
        connection.prepareStatement(
            """
            INSERT INTO $DEFAULT_STUDIO_SCHEMA.metadata_contributor (id, format_version, migration_location)
            VALUES (?, ?, ?)
            """.trimIndent(),
        ).use { statement ->
            statement.setString(1, contributorId)
            statement.setInt(2, METADATA_CONTRIBUTOR_FORMAT_VERSION)
            statement.setString(3, "classpath:db/studio/metadata/$contributorId")
            statement.executeUpdate()
        }
    }
}

internal fun HikariDataSource.removeProbe(contributorId: String, tableName: String) {
    require(TABLE_NAME.matches(tableName))
    connection.use { connection ->
        connection.autoCommit = false
        try {
            connection.createStatement().use { statement ->
                statement.execute("DROP TABLE IF EXISTS public.\"$tableName\"")
            }
            connection.prepareStatement(
                "DELETE FROM $DEFAULT_STUDIO_SCHEMA.lowcode_definition WHERE code = ?",
            ).use { statement ->
                statement.setString(1, contributorId)
                statement.executeUpdate()
            }
            connection.prepareStatement(
                "DELETE FROM $DEFAULT_STUDIO_SCHEMA.metadata_contributor WHERE id = ?",
            ).use { statement ->
                statement.setString(1, contributorId)
                statement.executeUpdate()
            }
            connection.commit()
        } catch (cause: Throwable) {
            connection.rollback()
            throw cause
        }
    }
}

internal fun HikariDataSource.relationExists(qualifiedName: String): Boolean = connection.use { connection ->
    connection.prepareStatement("SELECT to_regclass(?) IS NOT NULL").use { statement ->
        statement.setString(1, qualifiedName)
        statement.executeQuery().use { rows -> rows.next() && rows.getBoolean(1) }
    }
}

internal fun HikariDataSource.rowCount(tableName: String): Int {
    require(TABLE_NAME.matches(tableName))
    return connection.use { connection ->
        connection.createStatement().use { statement ->
            statement.executeQuery("SELECT count(*) FROM public.\"$tableName\"").use { rows ->
                rows.next()
                rows.getInt(1)
            }
        }
    }
}

private val TABLE_NAME = Regex("[a-z][a-z0-9_]*")
