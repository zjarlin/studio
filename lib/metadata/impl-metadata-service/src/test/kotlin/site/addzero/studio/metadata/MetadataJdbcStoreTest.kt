package site.addzero.studio.metadata

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.lowcode.generator.LowcodeMetadataDatabaseReader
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

    @Test
    fun `runtime ignores unavailable relation targets only for mapped superclasses`(@TempDir resources: Path) {
        withPostgresFixture(resources) { fixture ->
            val modelId = fixture.insertModelWithMissingRelationTarget("MAPPED_SUPERCLASS")
            val store = MetadataJdbcStore(fixture.dataSource, fixture.schema, EDITABLE_ID)

            val strictError = assertThrows<IllegalArgumentException> {
                fixture.dataSource.connection.use { connection ->
                    connection.schema = fixture.schema
                    LowcodeMetadataDatabaseReader.read(connection)
                }
            }
            assertTrue(strictError.message.orEmpty().contains("999999999"))

            val metadata = runBlocking {
                store.compile { it }
            }
            assertTrue(metadata.models.single { it.id == modelId }.relations.isEmpty())

            fixture.updateModelType(modelId, "ENTITY")
            val runtimeError = assertThrows<IllegalArgumentException> {
                runBlocking {
                    store.compile { }
                }
            }
            assertTrue(runtimeError.message.orEmpty().contains("999999999"))
        }
    }
}

private fun PostgresFixture.insertModelWithMissingRelationTarget(modelType: String): Long =
    dataSource.connection.use { connection ->
        connection.prepareStatement(
            """
            WITH source AS (
                INSERT INTO $schema.lowcode_model
                    (feature_id, model_code, name, class_name, table_name, model_type, entity_config)
                VALUES (?, 'runtimeSource', 'Runtime source', 'RuntimeSource', 'runtime_source', ?, '{}'::JSONB)
                RETURNING id
            )
            INSERT INTO $schema.lowcode_relation
                (model_id, order_no, relation_code, label, relation_type, target_model_id,
                 dissociate_action, required, list_visible, form_visible)
            SELECT id, 1, 'missingTarget', 'Missing target', 'MANY_TO_ONE', 999999999,
                   'NONE', FALSE, FALSE, FALSE
            FROM source
            RETURNING model_id
            """.trimIndent(),
        ).use { statement ->
            statement.setLong(1, editableFeatureId)
            statement.setString(2, modelType)
            statement.executeQuery().use { rows ->
                check(rows.next())
                rows.getLong(1)
            }
        }
    }

private fun PostgresFixture.updateModelType(modelId: Long, modelType: String) {
    dataSource.connection.use { connection ->
        connection.prepareStatement(
            "UPDATE $schema.lowcode_model SET model_type = ? WHERE id = ?",
        ).use { statement ->
            statement.setString(1, modelType)
            statement.setLong(2, modelId)
            assertEquals(1, statement.executeUpdate())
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
