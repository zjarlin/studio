package site.addzero.biz.iot.assembly

import java.sql.Connection

internal fun AssemblyDatabase.saveInteractions(
    connection: Connection,
    root: Long,
    modelOwners: List<AssemblyModelOwner>,
    previous: List<StoredInteraction>,
    input: AssemblyConfiguration,
    connectionIds: Map<String, Long>,
) {
    val previousIds = previous.map { it.id }.toSet()
    val desired = linkedMapOf<Pair<String, String>, Long>()
    val retained = mutableSetOf<Long>()
    (previous.map { it.owner } + root).distinct().forEach { owner ->
        connection.execute("DELETE FROM base_node_relation WHERE from_node_id=? AND relation IN ('PROPERTY','ACTION','EVENT')", owner)
    }
    modelOwners.forEach { owner ->
        owner.model.interactions.forEach { definition ->
            val key = owner.prefix + definition.key
            val kind = definition.kind.name
            val supplied = if (kind == "PROPERTY") input.properties.find { it.key == key }?.id?.takeUnless { it.startsWith("draft:") }?.nodeId() else null
            require(supplied == null || previous.any { it.id == supplied && it.kind == "PROPERTY" }) { "属性实例不属于当前装配" }
            val id = supplied ?: previous.find { it.owner == owner.id && it.kind == kind && it.identifier == definition.key }?.id
                ?: node(connection, kind, root)
            require(retained.add(id) && desired.put(kind to key, id) == null) { "装配能力身份或标识重复" }
            connection.execute("""INSERT INTO iot_interaction_instance(id,identifier,kind) VALUES (?,?,?)
                ON CONFLICT(id) DO UPDATE SET identifier=EXCLUDED.identifier,kind=EXCLUDED.kind""", id, definition.key, kind)
            connection.execute("UPDATE iot_node SET archived=false WHERE id=?", id)
            connection.link(owner.id, id, kind, definition.key)
        }
    }
    (previousIds - retained).forEach { id ->
        connection.execute("UPDATE iot_node SET archived=true WHERE id=?", id)
        connection.execute("DELETE FROM iot_aggregate_latest WHERE property_id=?", id)
    }
    val used = mutableSetOf<Long>()
    input.properties.forEach { property ->
        val interaction = requireNotNull(desired["PROPERTY" to property.key]) { "属性不在当前装配物模型中：${property.key}" }
        require(used.add(interaction)) { "属性绑定不能重复" }
        val target = requireNotNull(connectionIds[property.connectionId]) { "属性连接不在当前装配中" }
        // 自定义点类型、参数（白皮书 §5.7.7）与历史保存精度（白皮书 §5.2.5）
        // 随属性绑定持久化到 configuration；无自定义内容时仍写空对象，保持既有存储形态。
        val pointType = PointParameters.validatePointType(property.pointType)
        val precision = PointParameters.validateHistoryPrecision(property.historyPrecision)
        val configuration = if (pointType == DEFAULT_POINT_TYPE && property.parameters.isEmpty() && precision == null) "{}" else {
            mapper.writeValueAsString(PointConfiguration(pointType, property.parameters, precision))
        }
        saveBinding(connection, root, interaction, target, property.readAddress, property.writeAddress, property.scale, property.offset, property.quadratic, configuration)
    }
    input.actions.forEach { action ->
        val interaction = requireNotNull(desired["ACTION" to action.key]) { "动作不在当前装配物模型中：${action.key}" }
        require(used.add(interaction)) { "动作绑定不能重复" }
        val target = action.connectionId?.let { requireNotNull(connectionIds[it]) { "动作连接不在当前装配中" } }
        saveBinding(connection, root, interaction, target, null, null, 1.0, 0.0, 0.0, mapper.writeValueAsString(action.copy(connectionId = null)))
    }
    input.events.forEach { event ->
        val interaction = requireNotNull(desired["EVENT" to event.key]) { "事件不在当前装配物模型中：${event.key}" }
        require(used.add(interaction)) { "事件绑定不能重复" }
        val target = event.connectionId?.let { requireNotNull(connectionIds[it]) { "事件连接不在当前装配中" } }
        saveBinding(connection, root, interaction, target, null, null, 1.0, 0.0, 0.0, mapper.writeValueAsString(event.copy(connectionId = null)))
    }
    ((previousIds + retained) - used).forEach { connection.execute("DELETE FROM base_node_relation WHERE to_node_id=? AND relation='INTERACTION'", it) }
}

private fun AssemblyDatabase.saveBinding(
    connection: Connection,
    owner: Long,
    interaction: Long,
    target: Long?,
    readAddress: String?,
    writeAddress: String?,
    scale: Double,
    offset: Double,
    quadratic: Double,
    configuration: String,
) {
    val id = connection.rows("SELECT from_node_id FROM base_node_relation WHERE to_node_id=? AND relation='INTERACTION'", interaction) { it.getLong("from_node_id") }.singleOrNull()
        ?: node(connection, "BINDING", owner)
    connection.execute("""INSERT INTO iot_interaction_binding(id,read_address,write_address,scale,offset_value,quadratic,configuration) VALUES (?,?,?,?,?,?,${connection.jsonParameter})
        ON CONFLICT(id) DO UPDATE SET read_address=EXCLUDED.read_address,write_address=EXCLUDED.write_address,
        scale=EXCLUDED.scale,offset_value=EXCLUDED.offset_value,quadratic=EXCLUDED.quadratic,configuration=EXCLUDED.configuration,updated_at=${connection.nowSql}""",
        id, readAddress, writeAddress, scale, offset, quadratic, configuration)
    connection.singleLink(id, target, "CONNECTION")
    connection.link(id, interaction, "INTERACTION")
}
