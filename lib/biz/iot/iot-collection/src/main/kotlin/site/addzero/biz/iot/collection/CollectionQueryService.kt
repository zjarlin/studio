package site.addzero.biz.iot.collection

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import tools.jackson.databind.ObjectMapper
import java.sql.Connection
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset

@Single
class CollectionQueryService(
    private val dataSource: HikariDataSource,
    private val mapper: ObjectMapper,
    private val context: CallContextProvider,
) {
    fun status(bindingId: Long): CollectionStatus = dataSource.connection.use { connection ->
        connection.authorize(bindingId)
        connection.prepareStatement("""
            SELECT s.*, CASE
                WHEN b.status <> 1 OR d.status <> 1 OR b.configuration->>'transport' IS DISTINCT FROM 'POLLING' THEN 'DISABLED'
                WHEN s.binding_id IS NULL OR s.configuration_digest <> md5(b.configuration::text) THEN 'WAITING'
                WHEN s.next_poll_at < now() - INTERVAL '2 minutes' THEN 'STALE'
                ELSE s.state END AS effective_state
            FROM iot_driver_binding b JOIN iot_device d ON d.id = b.owner_node_id
            LEFT JOIN iot_collection_state s ON s.binding_id = b.id
            WHERE b.id = ? AND b.tenant_id IS NOT DISTINCT FROM ? AND b.deleted = 0 AND d.deleted = 0
        """.trimIndent()).use { statement ->
            statement.setLong(1, bindingId)
            statement.setObject(2, context.current.visitTenantId)
            statement.executeQuery().use { result ->
                check(result.next())
                CollectionStatus(bindingId, result.getString("effective_state"), result.instant("last_attempt_at"),
                    result.instant("last_success_at"), result.instant("next_poll_at"), result.getInt("consecutive_failures"), result.getString("error"))
            }
        }
    }

    fun history(bindingId: Long, from: Instant, to: Instant, limit: Int): List<TelemetrySample> {
        if (from >= to || Duration.between(from, to) > Duration.ofDays(31)) throw ValidationException("查询时间范围须大于 0 且不超过 31 天")
        if (limit !in 1..1000) throw ValidationException("查询条数须为 1 至 1000")
        return dataSource.connection.use { connection ->
            connection.authorize(bindingId)
            connection.prepareStatement("""
                SELECT sampled_at, identifier, value, raw_value, quality, error FROM iot_telemetry
                WHERE binding_id = ? AND tenant_id IS NOT DISTINCT FROM ?
                  AND sampled_at >= ? AND sampled_at < ?
                ORDER BY sampled_at DESC, identifier LIMIT ?
            """.trimIndent()).use { statement ->
                statement.setLong(1, bindingId)
                statement.setObject(2, context.current.visitTenantId)
                statement.setObject(3, from.atOffset(ZoneOffset.UTC))
                statement.setObject(4, to.atOffset(ZoneOffset.UTC))
                statement.setInt(5, limit)
                statement.executeQuery().use { result ->
                    buildList {
                        while (result.next()) add(TelemetrySample(
                            requireNotNull(result.instant("sampled_at")), result.getString("identifier"),
                            result.getString("value")?.let(mapper::readTree), result.getString("raw_value")?.let(mapper::readTree),
                            result.getString("quality"), result.getString("error"),
                        ))
                    }
                }
            }
        }
    }

    private fun Connection.authorize(bindingId: Long) {
        prepareStatement("""
            SELECT 1 FROM iot_driver_binding b JOIN iot_device d ON d.id = b.owner_node_id
            WHERE b.id = ? AND b.deleted = 0 AND d.deleted = 0
              AND b.tenant_id IS NOT DISTINCT FROM ?
        """.trimIndent()).use { statement ->
            statement.setLong(1, bindingId)
            statement.setObject(2, context.current.visitTenantId)
            statement.executeQuery().use {
                if (!it.next()) throw ValidationException("设备采集配置不存在或无权访问")
            }
        }
    }
}
