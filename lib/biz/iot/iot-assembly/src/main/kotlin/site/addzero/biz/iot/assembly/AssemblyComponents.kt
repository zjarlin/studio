package site.addzero.biz.iot.assembly

import site.addzero.iot.model.ThingComponent
import site.addzero.iot.model.ThingDefinition
import site.addzero.iot.model.ThingModels
import java.sql.Connection

internal data class AssemblyModelOwner(val id: Long, val prefix: String, val model: ThingDefinition)

internal fun AssemblyDatabase.saveComponents(
    connection: Connection,
    owner: Long,
    values: List<ComponentConfiguration>,
    models: ModelDocumentStore,
): List<AssemblyModelOwner> {
    require(values.size <= 100) { "组件实例不能超过 100 个" }
    val previous = connection.rows("SELECT to_node_id FROM base_node_relation WHERE from_node_id=? AND relation='COMPONENT'", owner) { it.getLong("to_node_id") }.toSet()
    val ids = mutableSetOf<Long>()
    val slots = mutableSetOf<String>()
    val result = values.map { value ->
        val definition = ThingModels.parse(models.get(connection, value.modelId.nodeId()).document)
        val component = ThingComponent(value.key, value.instanceKey, definition)
        require(slots.add(component.prefix)) { "组件实例键不能重复" }
        val existing = value.id?.takeUnless { it.startsWith("draft:") }?.nodeId()
        require(existing == null || existing in previous) { "组件不属于当前产品或设备" }
        val id = existing ?: node(connection, "COMPONENT", owner)
        require(ids.add(id)) { "组件身份不能重复" }
        val protocol = value.protocol?.let(mapper::writeValueAsString)
        connection.execute("""INSERT INTO iot_component_instance(id,component_key,instance_key,title,protocol_configuration,catalog_id,archived) VALUES (?,?,?,?,?,?,false)
            ON CONFLICT(id) DO UPDATE SET component_key=EXCLUDED.component_key,instance_key=EXCLUDED.instance_key,
                title=EXCLUDED.title,protocol_configuration=EXCLUDED.protocol_configuration,
                catalog_id=EXCLUDED.catalog_id,archived=false""",
            id, value.key, value.instanceKey, value.title, protocol,
            value.catalogId?.takeUnless { it.startsWith("draft:") }?.nodeId())
        connection.singleLink(id, value.modelId.nodeId(), "MODEL")
        AssemblyModelOwner(id, component.prefix + ".", definition)
    }
    connection.execute("DELETE FROM base_node_relation WHERE from_node_id=? AND relation='COMPONENT'", owner)
    result.forEachIndexed { index, component ->
        connection.execute("INSERT INTO base_node_relation(from_node_id,to_node_id,relation,slot,sort) VALUES (?,?,'COMPONENT',?,?)",
            owner, component.id, component.prefix.removeSuffix("."), index)
    }
    (previous - ids).forEach {
        connection.execute("UPDATE iot_component_instance SET archived=true WHERE id=?", it)
        connection.execute("UPDATE iot_node SET archived=true WHERE id=?", it)
    }
    return result
}
