package site.addzero.biz.iot.assembly

import site.addzero.iot.model.ThingComponent
import site.addzero.iot.model.ThingDefinition
import site.addzero.iot.model.ThingModels
import java.sql.Connection
import java.util.UUID

internal data class AssemblyModelOwner(val id: UUID, val prefix: String, val model: ThingDefinition)

internal fun AssemblyDatabase.saveComponents(
    connection: Connection,
    owner: UUID,
    values: List<ComponentConfiguration>,
    models: ModelDocumentStore,
): List<AssemblyModelOwner> {
    require(values.size <= 100) { "组件实例不能超过 100 个" }
    val previous = connection.rows("SELECT to_node_id FROM iot_node_link WHERE from_node_id=? AND relation='COMPONENT'", owner) { it.uuid("to_node_id") }.toSet()
    val ids = mutableSetOf<UUID>()
    val slots = mutableSetOf<String>()
    val result = values.map { value ->
        val definition = ThingModels.parse(models.get(connection, value.modelId.nodeId()).document)
        val component = ThingComponent(value.key, value.instanceKey, definition)
        require(slots.add(component.prefix)) { "组件实例键不能重复" }
        val existing = value.id?.takeUnless { it.startsWith("draft:") }?.nodeId()
        require(existing == null || existing in previous) { "组件不属于当前产品或设备" }
        val id = existing ?: node(connection, "COMPONENT", owner)
        require(ids.add(id)) { "组件身份不能重复" }
        connection.execute("""INSERT INTO iot_component_instance(id,component_key,instance_key,title) VALUES (?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET component_key=EXCLUDED.component_key,instance_key=EXCLUDED.instance_key,title=EXCLUDED.title""",
            id, value.key, value.instanceKey, value.title)
        connection.singleLink(id, value.modelId.nodeId(), "MODEL")
        AssemblyModelOwner(id, component.prefix + ".", definition)
    }
    connection.execute("DELETE FROM iot_node_link WHERE from_node_id=? AND relation='COMPONENT'", owner)
    result.forEachIndexed { index, component ->
        connection.execute("INSERT INTO iot_node_link(from_node_id,to_node_id,relation,slot,sort) VALUES (?,?,'COMPONENT',?,?)",
            owner, component.id, component.prefix.removeSuffix("."), index)
    }
    (previous - ids).forEach { connection.execute("UPDATE iot_node SET archived=true WHERE id=?", it) }
    return result
}
