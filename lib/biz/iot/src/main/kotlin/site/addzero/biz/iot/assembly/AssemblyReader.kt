package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.iot.model.ThingComponent
import site.addzero.iot.model.ThingModels
import site.addzero.iot.runtime.*
import site.addzero.iot.device.DeviceConnection
import java.sql.Connection
import java.util.UUID

@Single
class AssemblyReader(private val database: AssemblyDatabase, private val models: ModelDocumentStore) {
    fun connections(): List<ConnectionConfiguration> = database.read { connection ->
        connection.rows("""SELECT c.* FROM iot_connection c JOIN iot_node n ON n.id=c.id WHERE NOT n.archived
            AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?) ORDER BY c.name LIMIT 1000""", database.tenantId) { row ->
            ConnectionConfiguration(row.uuid("id").toString(), row.getString("name"), row.getString("driver_id"), row.getString("protocol_code"), row.getString("connection_string"),
                row.getLong("timeout_millis"), row.getLong("interval_millis"), row.getBoolean("enabled"))
        }
    }
    fun get(owner: AssemblyOwner): AssemblyView = database.read { connection -> view(connection, owner, database.owner(connection, owner)) }

    // The collector follows committed, previously authorized model links; it has no interactive tenant session.
    internal fun runtimeView(asset: ActiveAssembly): AssemblyView = database.read { view(it, asset.owner, asset.nodeId, authorizeModels = false) }

    internal fun view(connection: Connection, owner: AssemblyOwner, node: UUID, authorizeModels: Boolean = true): AssemblyView {
        val state = connection.rows("SELECT revision,enabled FROM iot_assembly_state WHERE owner_id=?", node) { it.getLong(1) to it.getBoolean(2) }.singleOrNull()
        val core = connection.target(node, "MODEL")
        val product = connection.target(node, "PRODUCT")?.let { id -> connection.rows("SELECT source_id FROM iot_node WHERE id=?", id) { it.getLong(1).toString() }.singleOrNull() }
        val components = connection.rows("""SELECT c.*,m.to_node_id AS model_id FROM iot_component_instance c
            JOIN iot_node_link o ON o.to_node_id=c.id AND o.relation='COMPONENT'
            JOIN iot_node_link m ON m.from_node_id=c.id AND m.relation='MODEL'
            WHERE o.from_node_id=? ORDER BY o.sort,c.component_key,c.instance_key""", node) {
            ComponentConfiguration(it.uuid("id").toString(), it.getString("component_key"), it.getString("instance_key"), it.getString("title"), it.uuid("model_id").toString())
        }
        val connections = connection.rows("""SELECT c.* FROM iot_connection c JOIN iot_node_link o ON o.to_node_id=c.id
            WHERE o.from_node_id=? AND o.relation='USES_CONNECTION' ORDER BY o.sort,c.name""", node) {
            ConnectionConfiguration(it.uuid("id").toString(), it.getString("name"), it.getString("driver_id"), it.getString("protocol_code"), it.getString("connection_string"),
                it.getLong("timeout_millis"), it.getLong("interval_millis"), it.getBoolean("enabled"))
        }
        val interactions = interactions(connection, node)
        val bindings = bindings(connection, interactions.map { it.id })
        val properties = interactions.filter { it.kind == "PROPERTY" }.mapNotNull { interaction ->
            bindings[interaction.id]?.let { binding ->
                PropertyConfiguration(interaction.id.toString(), interaction.key, requireNotNull(binding.connectionId).toString(), binding.readAddress, binding.writeAddress, binding.scale, binding.offset, binding.quadratic)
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
        val configuration = AssemblyConfiguration((state?.first ?: 0).toString(), core?.toString(), product, components, connections, properties, actions, events, state?.second ?: false)
        val documents = (listOfNotNull(core) + components.map { it.modelId.nodeId() }).distinct().map { models.get(connection, it, authorizeModels) }
        return AssemblyView(node.toString(), owner, configuration.expectedRevision, configuration, documents,
            interactions.map { InteractionIdentity(it.id.toString(), it.key, it.kind) })
    }

    internal fun plan(view: AssemblyView): DevicePlan {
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

internal data class StoredInteraction(val id: UUID, val owner: UUID, val key: String, val kind: String, val identifier: String)
internal fun interactions(connection: Connection, owner: UUID): List<StoredInteraction> = connection.rows("""
    WITH owners AS (
        SELECT ?::uuid AS id,''::text AS prefix
        UNION ALL
        SELECT c.id,c.component_key||'.'||c.instance_key||'.' FROM iot_node_link l
        JOIN iot_component_instance c ON c.id=l.to_node_id WHERE l.from_node_id=? AND l.relation='COMPONENT'
    )
    SELECT i.id,o.id AS owner_id,o.prefix||i.identifier AS full_key,i.kind,i.identifier FROM owners o
    JOIN iot_node_link l ON l.from_node_id=o.id AND l.relation IN ('PROPERTY','ACTION','EVENT')
    JOIN iot_interaction_instance i ON i.id=l.to_node_id
    JOIN iot_node n ON n.id=i.id AND n.archived=false
    ORDER BY o.prefix,i.kind,i.identifier
""", owner, owner) { StoredInteraction(it.uuid("id"), it.uuid("owner_id"), it.getString("full_key"), it.getString("kind"), it.getString("identifier")) }

private data class StoredBinding(val connectionId: UUID?, val readAddress: String?, val writeAddress: String?, val scale: Double, val offset: Double, val quadratic: Double, val configuration: String)
private fun bindings(connection: Connection, interactions: List<UUID>): Map<UUID, StoredBinding> {
    if (interactions.isEmpty()) return emptyMap()
    val ids = connection.createArrayOf("uuid", interactions.toTypedArray())
    return try { connection.rows("""
    SELECT b.*,i.to_node_id AS interaction_id,c.to_node_id AS connection_id FROM iot_node_link i JOIN iot_interaction_binding b ON b.id=i.from_node_id
    LEFT JOIN iot_node_link c ON c.from_node_id=b.id AND c.relation='CONNECTION'
    WHERE i.to_node_id=ANY(?) AND i.relation='INTERACTION'
""", ids) { it.uuid("interaction_id") to StoredBinding(it.getObject("connection_id", UUID::class.java), it.getString("read_address"), it.getString("write_address"), it.getDouble("scale"), it.getDouble("offset_value"), it.getDouble("quadratic"), it.getString("configuration")) }.toMap()
    } finally { ids.free() }
}
