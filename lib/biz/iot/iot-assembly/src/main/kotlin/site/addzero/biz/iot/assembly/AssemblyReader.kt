package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.iot.model.ThingComponent
import site.addzero.iot.model.ThingModels
import site.addzero.iot.runtime.*
import site.addzero.iot.device.DeviceConnection
import java.sql.Connection

@Single
class AssemblyReader(private val database: AssemblyDatabase, private val models: ModelDocumentStore) {
    /** 设备/产品必须属于当前租户；租户隔离由 `iot_node.tenant_id` 与调用上下文共同决定。 */
    fun requireOwner(owner: AssemblyOwner) = database.read { connection ->
        val table = when (owner.kind) {
            AssemblyKind.DEVICE -> "iot_device"
            AssemblyKind.PRODUCT -> "iot_product"
        }
        val id = owner.id.toLongOrNull()
            ?: throw site.addzero.platform.core.AuthorizationException("设备或产品不属于当前租户")
        val found = connection.rows(
            "SELECT id FROM $table WHERE id = ? AND deleted = 0",
            id,
        ) { it.getLong(1) }
        if (found.isEmpty()) {
            throw site.addzero.platform.core.AuthorizationException("设备或产品不属于当前租户")
        }
        val node = connection.rows(
            "SELECT id FROM iot_node WHERE source_type = ? AND source_id = ? AND archived = false AND (tenant_id IS NULL OR tenant_id IS NOT DISTINCT FROM ?)",
            table, id, database.tenantId,
        ) { it.getLong(1) }
        if (node.isEmpty()) {
            throw site.addzero.platform.core.AuthorizationException("设备或产品不属于当前租户")
        }
    }

    fun connections(): List<ConnectionConfiguration> = database.read { connection ->
        connection.rows("""SELECT c.* FROM iot_connection c JOIN iot_node n ON n.id=c.id WHERE NOT n.archived
            AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?) ORDER BY c.name LIMIT 1000""", database.tenantId) { row ->
            ConnectionConfiguration(row.getLong("id").toString(), row.getString("name"), row.getString("driver_id"), row.getString("protocol_code"), row.getString("connection_string"),
                row.getLong("timeout_millis"), row.getLong("interval_millis"), row.getBoolean("enabled"))
        }
    }
    fun get(owner: AssemblyOwner): AssemblyView = database.read { connection -> view(connection, owner, database.owner(connection, owner)) }

    // The collector follows committed, previously authorized model links; it has no interactive tenant session.
    internal fun runtimeView(asset: ActiveAssembly): AssemblyView = database.read { view(it, asset.owner, asset.nodeId, authorizeModels = false) }

    internal fun view(connection: Connection, owner: AssemblyOwner, node: Long, authorizeModels: Boolean = true): AssemblyView {
        val state = connection.rows("SELECT revision,enabled,protocol_configuration,connection_id FROM iot_assembly_state WHERE owner_id=?", node) {
            StoredState(it.getLong("revision"), it.getBoolean("enabled"), it.getString("protocol_configuration"), it.nullableLong("connection_id"))
        }.singleOrNull()
        val core = connection.target(node, "MODEL")
        val product = connection.target(node, "PRODUCT")?.let { id -> connection.rows("SELECT source_id FROM iot_node WHERE id=?", id) { it.getLong(1).toString() }.singleOrNull() }
        val components = connection.rows("""SELECT c.*,m.to_node_id AS model_id,b.to_node_id AS connection_id FROM iot_component_instance c
            JOIN iot_node cn ON cn.id=c.id AND cn.archived=false
            JOIN base_node_relation o ON o.to_node_id=c.id AND o.relation='COMPONENT'
            JOIN base_node_relation m ON m.from_node_id=c.id AND m.relation='MODEL'
            LEFT JOIN base_node_relation b ON b.from_node_id=c.id AND b.relation='COMPONENT_CONNECTION'
            WHERE o.from_node_id=? ORDER BY o.sort,c.component_key,c.instance_key""", node) {
            val protocol = it.getString("protocol_configuration")?.let { json ->
                database.mapper.readValue(json, AssemblyProtocolConfiguration::class.java)
            }
            ComponentConfiguration(it.getLong("id").toString(), it.nullableLong("catalog_id")?.toString(),
                it.getString("component_key"), it.getString("instance_key"),
                it.getString("title"), it.getLong("model_id").toString(), protocol, it.nullableLong("connection_id")?.toString())
        }
        val connections = connection.rows("""SELECT c.* FROM iot_connection c JOIN base_node_relation o ON o.to_node_id=c.id
            WHERE o.from_node_id=? AND o.relation='USES_CONNECTION' ORDER BY o.sort,c.name""", node) {
            ConnectionConfiguration(it.getLong("id").toString(), it.getString("name"), it.getString("driver_id"), it.getString("protocol_code"), it.getString("connection_string"),
                it.getLong("timeout_millis"), it.getLong("interval_millis"), it.getBoolean("enabled"))
        }
        val interactions = interactions(connection, node)
        val bindings = bindings(connection, interactions.map { it.id })
        val properties = interactions.filter { it.kind == "PROPERTY" }.mapNotNull { interaction ->
            bindings[interaction.id]?.let { binding ->
                val point = database.readPointConfiguration(binding.configuration)
                PropertyConfiguration(
                    interaction.id.toString(), interaction.key, requireNotNull(binding.connectionId).toString(),
                    binding.readAddress, binding.writeAddress, binding.scale, binding.offset, binding.quadratic,
                    point?.pointType ?: DEFAULT_POINT_TYPE, point?.parameters ?: emptyMap(), point?.historyPrecision,
                )
            }
        }
        val actions = interactions.filter { it.kind == "ACTION" }.mapNotNull { interaction ->
            bindings[interaction.id]?.let { binding ->
                database.mapper.readValue(binding.configuration, ActionBinding::class.java).copy(key = interaction.key, connectionId = binding.connectionId?.toString())
            }
        }
        val events = interactions.filter { it.kind == "EVENT" }.mapNotNull { interaction ->
            bindings[interaction.id]?.let { binding ->
                database.mapper.readValue(binding.configuration, EventBinding::class.java).copy(key = interaction.key, connectionId = binding.connectionId?.toString())
            }
        }
        val configuration = AssemblyConfiguration(
            (state?.revision ?: 0).toString(), core?.toString(), product, components, connections, properties, actions, events,
            state?.enabled ?: false, database.readProtocol(state?.protocolConfiguration), state?.connectionId?.toString(),
        )
        val documents = (listOfNotNull(core) + components.map { it.modelId.nodeId() }).distinct().map { models.get(connection, it, authorizeModels) }
        return AssemblyView(node.toString(), owner, configuration.expectedRevision, configuration, documents,
            interactions.map { InteractionIdentity(it.id.toString(), it.key, it.kind) })
    }

    fun plan(view: AssemblyView): DevicePlan {
        val configuration = view.configuration
        val documents = view.models.associateBy { it.id }
        return DevicePlans.compile(DeviceConfiguration(
            view.nodeId, view.revision,
            configuration.modelId?.let { ThingModels.parse(documents.getValue(it).document) },
            configuration.components.map { ThingComponent(it.key, it.instanceKey, ThingModels.parse(documents.getValue(it.modelId).document)) },
            configuration.connections.map { ConfiguredConnection(requireNotNull(it.id), DeviceConnection(it.connectionString, it.driverId, it.timeoutMillis), it.enabled) },
            configuration.properties.map { PropertyBinding(requireNotNull(it.id), it.key, it.connectionId, it.readAddress, it.writeAddress, it.scale, it.offset, it.quadratic) },
            configuration.actions, configuration.events,
        ))
    }
}

internal data class StoredState(val revision: Long, val enabled: Boolean, val protocolConfiguration: String?, val connectionId: Long?)

internal data class StoredInteraction(val id: Long, val owner: Long, val key: String, val kind: String, val identifier: String)
internal fun interactions(connection: Connection, owner: Long): List<StoredInteraction> = connection.rows("""
    WITH owners AS (
        SELECT CAST(? AS BIGINT) AS id,CAST('' AS TEXT) AS prefix
        UNION ALL
        SELECT c.id,c.component_key||'.'||c.instance_key||'.' FROM base_node_relation l
        JOIN iot_component_instance c ON c.id=l.to_node_id WHERE l.from_node_id=? AND l.relation='COMPONENT'
    )
    SELECT i.id,o.id AS owner_id,o.prefix||i.identifier AS full_key,i.kind,i.identifier FROM owners o
    JOIN base_node_relation l ON l.from_node_id=o.id AND l.relation IN ('PROPERTY','ACTION','EVENT')
    JOIN iot_interaction_instance i ON i.id=l.to_node_id
    JOIN iot_node n ON n.id=i.id AND n.archived=false
    ORDER BY o.prefix,i.kind,i.identifier
""", owner, owner) { StoredInteraction(it.getLong("id"), it.getLong("owner_id"), it.getString("full_key"), it.getString("kind"), it.getString("identifier")) }

private data class StoredBinding(val connectionId: Long?, val readAddress: String?, val writeAddress: String?, val scale: Double, val offset: Double, val quadratic: Double, val configuration: String)
private fun bindings(connection: Connection, interactions: List<Long>): Map<Long, StoredBinding> {
    if (interactions.isEmpty()) return emptyMap()
    val placeholders = interactions.joinToString(",") { "?" }
    return connection.rows("""
    SELECT b.*,i.to_node_id AS interaction_id,c.to_node_id AS connection_id FROM base_node_relation i JOIN iot_interaction_binding b ON b.id=i.from_node_id
    LEFT JOIN base_node_relation c ON c.from_node_id=b.id AND c.relation='CONNECTION'
    WHERE i.to_node_id IN ($placeholders) AND i.relation='INTERACTION'
""", *interactions.toTypedArray()) { it.getLong("interaction_id") to StoredBinding(it.nullableLong("connection_id"), it.getString("read_address"), it.getString("write_address"), it.getDouble("scale"), it.getDouble("offset_value"), it.getDouble("quadratic"), it.getString("configuration")) }.toMap()
}

/** 从装配状态还原本体协议模板；空值或解析失败视为未配置。 */
private fun AssemblyDatabase.readProtocol(configuration: String?): AssemblyProtocolConfiguration? {
    val text = configuration?.trim().orEmpty()
    if (text.isEmpty() || text == "{}" || text == "null") return null
    return runCatching { mapper.readValue(text, AssemblyProtocolConfiguration::class.java) }.getOrNull()
}

/** 从属性绑定的 configuration 还原自定义点类型与参数；空对象或解析失败按默认处理。 */
private fun AssemblyDatabase.readPointConfiguration(configuration: String?): PointConfiguration? {
    val text = configuration?.trim().orEmpty()
    if (text.isEmpty() || text == "{}") return null
    return runCatching { mapper.readValue(text, PointConfiguration::class.java) }.getOrNull()
}
