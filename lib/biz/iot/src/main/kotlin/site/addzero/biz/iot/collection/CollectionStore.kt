package site.addzero.biz.iot.collection

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import tools.jackson.databind.ObjectMapper
import java.sql.Connection
import java.time.OffsetDateTime
import java.time.ZoneOffset

@Single
class CollectionStore(
    private val dataSource: HikariDataSource,
    private val mapper: ObjectMapper,
) {
    internal fun dueBindings(): List<CollectionBinding> = dataSource.connection.use { connection ->
        connection.prepareStatement("""
            SELECT b.id, b.owner_node_id, b.tenant_id, b.configuration, COALESCE(s.consecutive_failures, 0) AS failures
            FROM iot_driver_binding b
            JOIN iot_device d ON d.id = b.owner_node_id
            LEFT JOIN iot_collection_state s ON s.binding_id = b.id
            WHERE b.deleted = 0 AND b.status = 1 AND d.deleted = 0 AND d.status = 1
              AND b.configuration->>'transport' = 'POLLING'
              AND (s.binding_id IS NULL OR s.next_poll_at <= now() OR s.configuration_digest <> md5(b.configuration::text))
            ORDER BY s.next_poll_at NULLS FIRST, b.id LIMIT 100
        """.trimIndent()).use { statement ->
            statement.executeQuery().use { result ->
                buildList {
                    while (result.next()) add(CollectionBinding(
                        result.getLong("id"), result.getLong("owner_node_id"), result.getObject("tenant_id") as Long?,
                        mapper.readTree(result.getString("configuration")), result.getInt("failures"),
                    ))
                }
            }
        }
    }

    internal fun append(binding: CollectionBinding, batch: CollectionBatch) {
        dataSource.connection.use { connection ->
            connection.autoCommit = false
            try {
                if (connection.isCurrent(binding)) {
                    if (batch.readings.isNotEmpty()) {
                        connection.prepareStatement("SELECT iot_ensure_telemetry_partition(?)").use {
                            it.setObject(1, batch.sampledAt.atOffset(ZoneOffset.UTC))
                            it.execute()
                        }
                        TelemetryWriter(mapper).append(connection, binding, batch)
                    }
                    connection.checkpoint(binding, batch)
                }
                connection.commit()
            } catch (error: Throwable) {
                connection.rollback()
                throw error
            }
        }
    }

    private fun Connection.isCurrent(binding: CollectionBinding): Boolean = prepareStatement("""
        SELECT b.id FROM iot_driver_binding b JOIN iot_device d ON d.id = b.owner_node_id
        WHERE b.id = ? AND b.owner_node_id = ? AND b.tenant_id IS NOT DISTINCT FROM ?
          AND b.deleted = 0 AND b.status = 1 AND d.deleted = 0 AND d.status = 1
          AND b.configuration = ?::jsonb
        FOR SHARE OF b, d
    """.trimIndent()).use { statement ->
        statement.setLong(1, binding.id)
        statement.setLong(2, binding.deviceId)
        statement.setObject(3, binding.tenantId)
        statement.setString(4, mapper.writeValueAsString(binding.configuration))
        statement.executeQuery().use { it.next() }
    }

    private fun Connection.checkpoint(binding: CollectionBinding, batch: CollectionBatch) {
        prepareStatement("""
            INSERT INTO iot_collection_state
                (binding_id, configuration_digest, state, last_attempt_at, last_success_at, next_poll_at, consecutive_failures, error)
            VALUES (?, md5(?::jsonb::text), ?, ?, ?, ?, ?, ?)
            ON CONFLICT (binding_id) DO UPDATE SET
                configuration_digest = EXCLUDED.configuration_digest, state = EXCLUDED.state,
                last_attempt_at = EXCLUDED.last_attempt_at,
                last_success_at = COALESCE(EXCLUDED.last_success_at, iot_collection_state.last_success_at),
                next_poll_at = EXCLUDED.next_poll_at, consecutive_failures = EXCLUDED.consecutive_failures,
                error = EXCLUDED.error
        """.trimIndent()).use { statement ->
            statement.setLong(1, binding.id)
            statement.setString(2, mapper.writeValueAsString(binding.configuration))
            statement.setString(3, if (batch.successful) "RUNNING" else "ERROR")
            statement.setObject(4, batch.sampledAt.atOffset(ZoneOffset.UTC))
            statement.setObject(5, batch.sampledAt.takeIf { batch.successful }?.atOffset(ZoneOffset.UTC))
            statement.setObject(6, batch.nextPollAt.atOffset(ZoneOffset.UTC))
            statement.setInt(7, if (batch.successful) 0 else (binding.failures + 1).coerceAtMost(1_000_000))
            statement.setString(8, batch.error?.take(1000))
            statement.executeUpdate()
        }
    }
}

internal fun java.sql.ResultSet.instant(column: String) = getObject(column, OffsetDateTime::class.java)?.toInstant()
