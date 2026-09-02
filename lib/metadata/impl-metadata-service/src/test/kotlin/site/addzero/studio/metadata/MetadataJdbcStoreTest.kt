package site.addzero.studio.metadata

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path

class MetadataJdbcStoreTest {
    @Test
    fun `compile restores pooled connection schema`(@TempDir resources: Path) {
        withPostgresFixture(resources) { fixture ->
            pooledDataSource().use { dataSource ->
                val initialSchema = dataSource.connection.use { connection -> connection.schema }

                runBlocking {
                    MetadataJdbcStore(dataSource, fixture.schema, EDITABLE_ID).compile { }
                }

                val reusedSchema = dataSource.connection.use { connection -> connection.schema }
                assertEquals(initialSchema, reusedSchema)
            }
        }
    }
}

private fun pooledDataSource(): HikariDataSource = HikariDataSource(HikariConfig().apply {
    jdbcUrl = requireNotNull(System.getenv("DB_JDBC_URL"))
    username = requireNotNull(System.getenv("DB_USERNAME"))
    password = requireNotNull(System.getenv("DB_PASSWORD"))
    maximumPoolSize = 1
    minimumIdle = 0
})
