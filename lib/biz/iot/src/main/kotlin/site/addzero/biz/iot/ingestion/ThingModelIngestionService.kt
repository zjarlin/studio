package site.addzero.biz.iot.ingestion

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.biz.iot.driver.DriverCatalog
import site.addzero.iot.driver.DriverDecodeRequest
import site.addzero.iot.driver.IotEventEnvelope
import site.addzero.iot.driver.IotEventType
import site.addzero.iot.driver.PayloadEncoding
import tools.jackson.databind.ObjectMapper
import java.sql.Connection
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset

data class InboundIngestionRequest(
    val sourceNodeKey: String,
    val channel: String,
    val payload: String,
    val payloadEncoding: PayloadEncoding = PayloadEncoding.TEXT,
    val attributes: Map<String, String> = emptyMap(),
)

data class InboundIngestionResult(
    val accepted: Int,
    val ignored: Int,
    val events: List<InboundEventResult>,
)

data class InboundEventResult(
    val eventType: String,
    val thingIdentifier: String?,
    val accepted: Boolean,
    val reason: String? = null,
)

interface InboundIngestionService {
    suspend fun ingest(request: InboundIngestionRequest): InboundIngestionResult
}

/** Runtime adapter for push transports such as gateway HTTP callbacks. */
@Single
class ThingModelIngestionService(
    private val dataSource: HikariDataSource,
    private val catalog: DriverCatalog,
    private val mapper: ObjectMapper,
) : InboundIngestionService {
    override suspend fun ingest(request: InboundIngestionRequest): InboundIngestionResult {
        val routes = findRoutes(request.sourceNodeKey)
        val results = mutableListOf<InboundEventResult>()
        var decodedCount = 0
        routes.forEach { route ->
            val decoded = catalog.decode(
                DriverDecodeRequest(
                    capabilityKey = route.capabilityKey,
                    channel = request.channel,
                    payload = request.payload,
                    payloadEncoding = request.payloadEncoding,
                    config = selectDecodeConfiguration(route.capabilityKey, route.bindingConfiguration, route.connectionConfiguration),
                    attributes = request.attributes,
                ),
            )
            decodedCount += decoded.size
            val properties = decoded.filter { event -> acceptsDecodedEvent(route.capabilityKey, request.sourceNodeKey, event) }
            val identifiers = propertyIdentifiers(route.thingModelId)
            val routeResults = properties.map { event ->
                val identifier = event.thingIdentifier
                when {
                    identifier.isNullOrBlank() -> InboundEventResult(event.eventType.name, identifier, false, "解码结果缺少属性标识")
                    identifier !in identifiers -> InboundEventResult(event.eventType.name, identifier, false, "属性不属于绑定物模型")
                    else -> InboundEventResult(event.eventType.name, identifier, true)
                }
            }
            persist(route, properties.zip(routeResults).filter { it.second.accepted }.map { it.first })
            results += routeResults
        }
        val accepted = results.count { it.accepted }
        return InboundIngestionResult(accepted, decodedCount - accepted, results)
    }

    private fun findRoutes(sourceNodeKey: String): List<IngestionRoute> = dataSource.connection.use { connection ->
        val deviceId = connection.prepareStatement("""
            SELECT id, tenant_id FROM iot_device
            WHERE (device_key = ? OR CAST(id AS TEXT) = ?) AND deleted = 0 AND status = 1
            ORDER BY id LIMIT 1
        """.trimIndent()).use { statement ->
            statement.setString(1, sourceNodeKey)
            statement.setString(2, sourceNodeKey)
            statement.executeQuery().use { result -> if (result.next()) result.getLong("id") to (result.getObject("tenant_id") as Long?) else null }
        } ?: throw IllegalArgumentException("未找到上报设备: $sourceNodeKey")
        connection.prepareStatement("""
            SELECT tb.thing_model_id, tb.capability_key AS binding_capability_key,
                   tb.configuration AS binding_configuration,
                   db.id AS connection_binding_id, db.capability_key AS connection_capability_key,
                   db.configuration AS connection_configuration
            FROM iot_thing_binding tb
            JOIN iot_driver_binding db ON db.id = tb.connection_binding_id
            WHERE tb.owner_node_id = ? AND tb.deleted = 0 AND tb.status = 1
              AND db.deleted = 0 AND db.status = 1
            ORDER BY tb.id
        """.trimIndent()).use { statement ->
            statement.setLong(1, deviceId.first)
            statement.executeQuery().use { result ->
                buildList {
                    while (result.next()) add(
                        IngestionRoute(
                            deviceId = deviceId.first,
                            tenantId = deviceId.second,
                            connectionBindingId = result.getLong("connection_binding_id"),
                            thingModelId = result.getLong("thing_model_id"),
                            capabilityKey = result.getString("binding_capability_key") ?: result.getString("connection_capability_key"),
                            bindingConfiguration = mapper.readTree(result.getString("binding_configuration")),
                            connectionConfiguration = mapper.readTree(result.getString("connection_configuration")),
                        ),
                    )
                }.takeIf(List<IngestionRoute>::isNotEmpty)
                    ?: throw IllegalArgumentException("设备尚未配置可用的物模型接入映射")
            }
        }
    }

    private fun propertyIdentifiers(thingModelId: Long): Set<String> = dataSource.connection.use { connection ->
        connection.prepareStatement("""
            SELECT identifier FROM iot_thing_model
            WHERE id = ? AND deleted = 0 AND type = '1'
        """.trimIndent()).use { statement ->
            statement.setLong(1, thingModelId)
            statement.executeQuery().use { result -> buildSet { while (result.next()) result.getString(1)?.let(::add) } }
        }
    }

    private fun persist(route: IngestionRoute, events: List<IotEventEnvelope>) {
        if (events.isEmpty()) return
        dataSource.connection.use { connection ->
            connection.autoCommit = false
            try {
                events.forEach { event ->
                    val sampledAt = Instant.ofEpochMilli(event.occurredAtEpochMillis.coerceAtLeast(0)).atOffset(ZoneOffset.UTC)
                    connection.prepareStatement("SELECT iot_ensure_telemetry_partition(?)").use {
                        it.setObject(1, sampledAt)
                        it.execute()
                    }
                    write(connection, route, event, sampledAt)
                }
                connection.commit()
            } catch (error: Throwable) {
                connection.rollback()
                throw error
            }
        }
    }

    private fun write(connection: Connection, route: IngestionRoute, event: IotEventEnvelope, sampledAt: OffsetDateTime) {
        val identifier = requireNotNull(event.thingIdentifier)
        val value = event.value?.let(mapper::writeValueAsString)
        connection.prepareStatement("""
            INSERT INTO iot_telemetry (sampled_at, binding_id, tenant_id, device_id, identifier, value, raw_value, quality, error)
            VALUES (?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, 'OK', NULL)
            ON CONFLICT (sampled_at, binding_id, identifier) DO UPDATE SET
                tenant_id = EXCLUDED.tenant_id, device_id = EXCLUDED.device_id,
                value = EXCLUDED.value, raw_value = EXCLUDED.raw_value, quality = EXCLUDED.quality, error = EXCLUDED.error
        """.trimIndent()).use { statement ->
            statement.setObject(1, sampledAt)
            statement.setLong(2, route.connectionBindingId)
            statement.setObject(3, route.tenantId)
            statement.setLong(4, route.deviceId)
            statement.setString(5, identifier)
            statement.setString(6, value)
            statement.setString(7, value)
            statement.executeUpdate()
        }
        connection.prepareStatement("""
            INSERT INTO iot_telemetry_latest (sampled_at, binding_id, tenant_id, device_id, identifier, value, raw_value, quality, error)
            VALUES (?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, 'OK', NULL)
            ON CONFLICT (binding_id, identifier) DO UPDATE SET
                sampled_at = EXCLUDED.sampled_at, tenant_id = EXCLUDED.tenant_id, device_id = EXCLUDED.device_id,
                value = EXCLUDED.value, raw_value = EXCLUDED.raw_value, quality = EXCLUDED.quality, error = EXCLUDED.error
            WHERE iot_telemetry_latest.sampled_at <= EXCLUDED.sampled_at
        """.trimIndent()).use { statement ->
            statement.setObject(1, sampledAt)
            statement.setLong(2, route.connectionBindingId)
            statement.setObject(3, route.tenantId)
            statement.setLong(4, route.deviceId)
            statement.setString(5, identifier)
            statement.setString(6, value)
            statement.setString(7, value)
            statement.executeUpdate()
        }
    }
}

internal fun selectDecodeConfiguration(
    capabilityKey: String?,
    bindingConfiguration: tools.jackson.databind.JsonNode,
    connectionConfiguration: tools.jackson.databind.JsonNode,
): tools.jackson.databind.JsonNode = if (capabilityKey == null) bindingConfiguration else connectionConfiguration

internal fun acceptsDecodedEvent(
    capabilityKey: String?,
    requestSourceNodeKey: String,
    event: IotEventEnvelope,
): Boolean = event.eventType == IotEventType.PROPERTY_REPORTED &&
    (capabilityKey == null || event.sourceNodeKey == null || event.sourceNodeKey == requestSourceNodeKey)

private data class IngestionRoute(
    val deviceId: Long,
    val tenantId: Long?,
    val connectionBindingId: Long,
    val thingModelId: Long,
    val capabilityKey: String?,
    val bindingConfiguration: tools.jackson.databind.JsonNode,
    val connectionConfiguration: tools.jackson.databind.JsonNode,
)
