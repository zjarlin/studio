package site.addzero.biz.iot.collection

import tools.jackson.databind.ObjectMapper
import java.sql.Connection
import java.sql.PreparedStatement
import java.time.ZoneOffset

internal class TelemetryWriter(private val mapper: ObjectMapper) {
    fun append(connection: Connection, binding: CollectionBinding, batch: CollectionBatch) {
        connection.prepareStatement("""
            INSERT INTO iot_telemetry (sampled_at, binding_id, tenant_id, device_id, identifier, value, raw_value, quality, error)
            VALUES (?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?)
        """.trimIndent()).use { history ->
            connection.prepareStatement("""
                INSERT INTO iot_telemetry_latest (sampled_at, binding_id, tenant_id, device_id, identifier, value, raw_value, quality, error)
                VALUES (?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?)
                ON CONFLICT (binding_id, identifier) DO UPDATE SET
                    sampled_at = EXCLUDED.sampled_at, tenant_id = EXCLUDED.tenant_id, device_id = EXCLUDED.device_id,
                    value = EXCLUDED.value, raw_value = EXCLUDED.raw_value, quality = EXCLUDED.quality, error = EXCLUDED.error
                WHERE iot_telemetry_latest.sampled_at <= EXCLUDED.sampled_at
            """.trimIndent()).use { latest ->
                for (reading in batch.readings) {
                    for (statement in listOf(history, latest)) {
                        statement.bind(binding, batch, reading)
                        statement.addBatch()
                    }
                }
                history.executeBatch()
                latest.executeBatch()
            }
        }
    }

    private fun PreparedStatement.bind(binding: CollectionBinding, batch: CollectionBatch, reading: site.addzero.iot.polling.PointReading) {
        setObject(1, batch.sampledAt.atOffset(ZoneOffset.UTC))
        setLong(2, binding.id)
        setObject(3, binding.tenantId)
        setLong(4, binding.deviceId)
        setString(5, reading.identifier)
        setString(6, reading.value?.let(mapper::writeValueAsString))
        setString(7, reading.rawValue?.let(mapper::writeValueAsString))
        setString(8, reading.quality)
        setString(9, reading.error?.take(1000))
    }
}
