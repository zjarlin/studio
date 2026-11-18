package site.addzero.biz.iot.ingestion

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import site.addzero.biz.iot.assembly.sqlite
import site.addzero.biz.iot.assembly.jsonParameter
import site.addzero.biz.iot.driver.DriverCatalog
import site.addzero.iot.driver.DriverDecodeRequest
import site.addzero.iot.driver.IotEventEnvelope
import site.addzero.iot.driver.IotEventType
import site.addzero.iot.driver.PayloadEncoding
import tools.jackson.databind.JsonNode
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

    suspend fun ingestConnection(
        connectionBindingId: Long,
        channel: String,
        payload: String,
        payloadEncoding: PayloadEncoding = PayloadEncoding.TEXT,
        attributes: Map<String, String> = emptyMap(),
    ): InboundIngestionResult
}

/** 推送型接入（HTTP 网关回调、MQTT 订阅）进入物模型取数的运行态适配层。 */
@Single
class InboundThingModelIngestionService(
    private val dataSource: HikariDataSource,
    private val catalog: DriverCatalog,
    private val mapper: ObjectMapper,
) : InboundIngestionService {
    private val logger = LoggerFactory.getLogger(javaClass)

    override suspend fun ingest(request: InboundIngestionRequest): InboundIngestionResult {
        val routes = findRoutes(request.sourceNodeKey)
        return ingestRoutes(routes, request.channel, request.payload, request.payloadEncoding, request.attributes)
    }

    override suspend fun ingestConnection(
        connectionBindingId: Long,
        channel: String,
        payload: String,
        payloadEncoding: PayloadEncoding,
        attributes: Map<String, String>,
    ): InboundIngestionResult = ingestRoutes(
        findRoutesByConnection(connectionBindingId), channel, payload, payloadEncoding, attributes,
    )

    private suspend fun ingestRoutes(
        routes: List<IngestionRoute>,
        channel: String,
        payload: String,
        payloadEncoding: PayloadEncoding,
        attributes: Map<String, String>,
    ): InboundIngestionResult {
        val results = mutableListOf<InboundEventResult>()
        var decodedCount = 0
        routes.forEach { route ->
            val decoded = catalog.decode(
                DriverDecodeRequest(
                    capabilityKey = route.capabilityKey,
                    channel = channel,
                    payload = payload,
                    payloadEncoding = payloadEncoding,
                    config = selectDecodeConfiguration(route.capabilityKey, route.bindingConfiguration, route.connectionConfiguration),
                    attributes = attributes,
                    context = route.bindingConfiguration,
                ),
            )
            decodedCount += decoded.size
            val properties = decoded.filter { event -> acceptsDecodedEvent(route, event) }
            val identifiers = propertyIdentifiers(route)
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
        val device = connection.prepareStatement("""
            SELECT id FROM iot_device
            WHERE (device_key = ? OR CAST(id AS TEXT) = ?) AND deleted = 0
            ORDER BY id LIMIT 1
        """.trimIndent()).use { statement ->
            statement.setString(1, sourceNodeKey)
            statement.setString(2, sourceNodeKey)
            statement.executeQuery().use { result -> if (result.next()) result.getLong("id") else null }
        } ?: throw IllegalArgumentException("未找到上报设备: $sourceNodeKey")
        routesByOwner(connection, device, tenantOf(connection, device))
    }

    private fun findRoutesByConnection(connectionBindingId: Long): List<IngestionRoute> = dataSource.connection.use { connection ->
        connection.prepareStatement("""
            SELECT owner_node_id, tenant_id
            FROM iot_driver_binding
            WHERE id = ? AND deleted = 0 AND status = 1
        """.trimIndent()).use { statement ->
            statement.setLong(1, connectionBindingId)
            statement.executeQuery().use { result ->
                if (!result.next()) throw IllegalArgumentException("连接绑定不存在或已停用: $connectionBindingId")
                routesByOwner(connection, result.getLong("owner_node_id"), result.getObject("tenant_id") as Long?, connectionBindingId)
            }
        }
    }

    private fun tenantOf(connection: Connection, ownerNodeId: Long): Long? =
        connection.prepareStatement("SELECT tenant_id FROM iot_node WHERE source_type='iot_device' AND source_id=? AND archived=false ORDER BY id LIMIT 1").use { statement ->
            statement.setLong(1, ownerNodeId)
            statement.executeQuery().use { result -> if (result.next()) result.getObject("tenant_id") as Long? else null }
        }

    private fun routesByOwner(connection: Connection, ownerNodeId: Long, tenantId: Long?, connectionBindingId: Long? = null): List<IngestionRoute> =
        connection.prepareStatement("""
            SELECT tb.thing_model_id, tb.capability_key AS binding_capability_key,
                   tb.configuration AS binding_configuration,
                   db.id AS connection_binding_id, db.capability_key AS connection_capability_key,
                   db.configuration AS connection_configuration
            FROM iot_thing_binding tb
            JOIN iot_driver_binding db ON db.id = tb.connection_binding_id
            WHERE tb.owner_node_id = ? AND tb.deleted = 0 AND tb.status = 1
              AND db.deleted = 0 AND db.status = 1
              AND (CAST(? AS BIGINT) IS NULL OR db.id = CAST(? AS BIGINT))
            ORDER BY tb.id
        """.trimIndent()).use { statement ->
            statement.setLong(1, ownerNodeId)
            statement.setObject(2, connectionBindingId)
            statement.setObject(3, connectionBindingId)
            statement.executeQuery().use { result ->
                buildList {
                    while (result.next()) add(
                        IngestionRoute(
                            deviceId = ownerNodeId,
                            tenantId = tenantId,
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

    /**
     * 解码属性标识的白名单来源：
     * - 旧绑定 thing_model_id > 0：沿用 iot_thing_model 的属性标识，兼容存量配置。
     * - 新绑定 thing_model_id = 0：目标属性来自当前 owner 的 WoT 物模型，
     *   白名单取本体 + 组件实例下全部 PROPERTY 交互的完整标识（含组件前缀）。
     */
    private fun propertyIdentifiers(route: IngestionRoute): Set<String> = dataSource.connection.use { connection ->
        if (route.thingModelId > 0) {
            connection.prepareStatement("""
                SELECT identifier FROM iot_thing_model
                WHERE id = ? AND deleted = 0 AND type = '1'
            """.trimIndent()).use { statement ->
                statement.setLong(1, route.thingModelId)
                statement.executeQuery().use { result ->
                    buildSet { while (result.next()) result.getString(1)?.let(::add) }
                }
            }
        } else {
            // owner_node_id 是 iot_device / iot_product 的业务 id，先定位其图节点。
            val node = connection.prepareStatement("""
                SELECT id FROM iot_node
                WHERE source_type IN ('iot_device','iot_product') AND source_id = ? AND archived = false
                ORDER BY CASE source_type WHEN 'iot_device' THEN 0 ELSE 1 END LIMIT 1
            """.trimIndent()).use { statement ->
                statement.setLong(1, route.deviceId)
                statement.executeQuery().use { result -> if (result.next()) result.getLong("id") else null }
            } ?: return@use emptySet()
            // 与 AssemblyReader.interactions 同口径：本体直接标识 + 组件实例「组件键.实例键.」前缀。
            connection.prepareStatement("""
                WITH owners AS (
                    SELECT CAST(? AS BIGINT) AS id, CAST('' AS TEXT) AS prefix
                    UNION ALL
                    SELECT c.id, c.component_key || '.' || c.instance_key || '.'
                    FROM base_node_relation l JOIN iot_component_instance c ON c.id = l.to_node_id
                    WHERE l.from_node_id = ? AND l.relation = 'COMPONENT'
                )
                SELECT o.prefix || i.identifier AS full_key FROM owners o
                JOIN base_node_relation l ON l.from_node_id = o.id AND l.relation = 'PROPERTY'
                JOIN iot_interaction_instance i ON i.id = l.to_node_id
                JOIN iot_node n ON n.id = i.id AND n.archived = false
            """.trimIndent()).use { statement ->
                statement.setLong(1, node)
                statement.setLong(2, node)
                statement.executeQuery().use { result ->
                    buildSet { while (result.next()) result.getString("full_key")?.let(::add) }
                }
            }
        }
    }

    /**
     * 一条网关上报可能携带多台子设备：`sourceNodeKey` 能匹配到 iot_device 时数据落到该设备，
     * 匹配不到才回退到映射卡所属的 owner（兼容网关本身作为 owner 的存量配置）。
     */
    private fun persist(route: IngestionRoute, events: List<IotEventEnvelope>) {
        if (events.isEmpty()) return
        dataSource.connection.use { connection ->
            connection.autoCommit = false
            try {
                val owners = mutableMapOf<String, DeviceOwner?>()
                events.forEach { event ->
                    val sampledAt = Instant.ofEpochMilli(event.occurredAtEpochMillis.coerceAtLeast(0)).atOffset(ZoneOffset.UTC)
                    if (!connection.sqlite) {
                        connection.prepareStatement("SELECT iot_ensure_telemetry_partition(?)").use {
                            it.setObject(1, sampledAt)
                            it.execute()
                        }
                    }
                    val key = event.sourceNodeKey?.takeIf(String::isNotBlank)
                    val owner = if (key == null) null else owners.getOrPut(key) { resolveDeviceOwner(connection, key, route) }
                    write(connection, route, event, sampledAt, owner ?: DeviceOwner(route.deviceId, route.tenantId))
                }
                connection.commit()
            } catch (error: Throwable) {
                connection.rollback()
                throw error
            }
        }
    }

    /** 按 device_key 或数字 id 匹配设备；租户沿用 iot_node 上的归属，与 routesByOwner 同口径。 */
    private fun resolveDeviceOwner(connection: Connection, sourceNodeKey: String, route: IngestionRoute): DeviceOwner? =
        connection.prepareStatement("""
            SELECT id FROM iot_device
            WHERE (device_key = ? OR CAST(id AS TEXT) = ?) AND deleted = 0
            ORDER BY id LIMIT 1
        """.trimIndent()).use { statement ->
            statement.setString(1, sourceNodeKey)
            statement.setString(2, sourceNodeKey)
            statement.executeQuery().use { result ->
                if (!result.next()) {
                    logger.warn("上报来源设备 {} 未匹配到 iot_device，归属回退到映射 owner {}", sourceNodeKey, route.deviceId)
                    null
                } else {
                    val deviceId = result.getLong("id")
                    DeviceOwner(deviceId, tenantOf(connection, deviceId))
                }
            }
        }

    private fun write(
        connection: Connection,
        route: IngestionRoute,
        event: IotEventEnvelope,
        sampledAt: OffsetDateTime,
        owner: DeviceOwner,
    ) {
        val identifier = requireNotNull(event.thingIdentifier)
        val value = event.value?.let(mapper::writeValueAsString)
        connection.prepareStatement("""
            INSERT INTO iot_telemetry (sampled_at, binding_id, tenant_id, device_id, identifier, value, raw_value, quality, error)
            VALUES (?, ?, ?, ?, ?, ${connection.jsonParameter}, ${connection.jsonParameter}, 'OK', NULL)
            ON CONFLICT (sampled_at, binding_id, identifier) DO UPDATE SET
                tenant_id = EXCLUDED.tenant_id, device_id = EXCLUDED.device_id,
                value = EXCLUDED.value, raw_value = EXCLUDED.raw_value, quality = EXCLUDED.quality, error = EXCLUDED.error
        """.trimIndent()).use { statement ->
            statement.setObject(1, sampledAt)
            statement.setLong(2, route.connectionBindingId)
            statement.setObject(3, owner.tenantId)
            statement.setLong(4, owner.deviceId)
            statement.setString(5, identifier)
            statement.setString(6, value)
            statement.setString(7, value)
            statement.executeUpdate()
        }
        connection.prepareStatement("""
            INSERT INTO iot_telemetry_latest (sampled_at, binding_id, tenant_id, device_id, identifier, value, raw_value, quality, error)
            VALUES (?, ?, ?, ?, ?, ${connection.jsonParameter}, ${connection.jsonParameter}, 'OK', NULL)
            ON CONFLICT (binding_id, identifier) DO UPDATE SET
                sampled_at = EXCLUDED.sampled_at, tenant_id = EXCLUDED.tenant_id, device_id = EXCLUDED.device_id,
                value = EXCLUDED.value, raw_value = EXCLUDED.raw_value, quality = EXCLUDED.quality, error = EXCLUDED.error
            WHERE iot_telemetry_latest.sampled_at <= EXCLUDED.sampled_at
        """.trimIndent()).use { statement ->
            statement.setObject(1, sampledAt)
            statement.setLong(2, route.connectionBindingId)
            statement.setObject(3, owner.tenantId)
            statement.setLong(4, owner.deviceId)
            statement.setString(5, identifier)
            statement.setString(6, value)
            statement.setString(7, value)
            statement.executeUpdate()
        }
    }
}

internal fun selectDecodeConfiguration(
    capabilityKey: String?,
    bindingConfiguration: JsonNode,
    connectionConfiguration: JsonNode,
): JsonNode = if (capabilityKey == null) bindingConfiguration else connectionConfiguration

/**
 * 专有编解码能力按绑定上下文过滤事件：`sourceNodeKey` 限定来源设备，`thingIdentifier` 限定属性标识。
 * 两者都为 null 时不做过滤，兼容连接级整包解码。
 *
 * 通用字段映射（capabilityKey 为空）既能用 mappings[].identifier 精确标识单个属性，
 * 也能用前缀+编号区间批量产出多个标识，故跳过按绑定上下文的精确过滤，
 * 统一交给物模型白名单校验；专有 codec 中：
 * - 单属性模式按 thingIdentifier 精确放行；
 * - 按设备模式只按 sourceNodeKey 放行，thingIdentifier 应由界面清空；
 * - 整包透传两者都为空，全部交给物模型白名单。
 */
internal fun acceptsDecodedEvent(route: IngestionRoute, event: IotEventEnvelope): Boolean =
    event.eventType == IotEventType.PROPERTY_REPORTED &&
        (route.sourceNodeKey == null || event.sourceNodeKey == route.sourceNodeKey) &&
        (route.capabilityKey == null || route.thingIdentifier == null || event.thingIdentifier == route.thingIdentifier)

/** 遥测落库的设备与租户归属；与绑定 id（连接维度）分离，支持一网关带多设备。 */
internal data class DeviceOwner(
    val deviceId: Long,
    val tenantId: Long?,
)

internal data class IngestionRoute(
    val deviceId: Long,
    val tenantId: Long?,
    val connectionBindingId: Long,
    val thingModelId: Long,
    val capabilityKey: String?,
    val bindingConfiguration: JsonNode,
    val connectionConfiguration: JsonNode,
    val sourceNodeKey: String? = bindingConfiguration["sourceNodeKey"]?.stringValue(),
    val thingIdentifier: String? = bindingConfiguration["thingIdentifier"]?.stringValue(),
)
