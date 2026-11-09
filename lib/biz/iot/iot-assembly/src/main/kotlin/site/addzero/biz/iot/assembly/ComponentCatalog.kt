package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.iot.model.ThingModels
import site.addzero.platform.core.ValidationException
import java.sql.Connection

/**
 * 组件库条目：组件就是「一种协议 + 一个物模型」的可复用定义。
 *
 * 组件不绑定现场连接、不属于某个产品，也不带用户手填的键名：
 * 标识由协议与物模型派生（`modbus-strict:motor-meter`），标题同样派生，避免用户
 * 为同一个电表反复起名。产品的成套清单和设备的装配都只引用这里的 id。
 */
data class ComponentCatalogEntry(
    val id: String,
    val key: String,
    val title: String,
    val modelId: String,
    val protocol: AssemblyProtocolConfiguration,
)

data class ComponentCatalogInput(
    val id: String? = null,
    val title: String? = null,
    val modelId: String,
    val protocol: AssemblyProtocolConfiguration,
)

@Single
class ComponentCatalog(
    private val database: AssemblyDatabase,
    private val models: ModelDocumentStore,
) {
    fun list(keyword: String? = null, limit: Int = 500): List<ComponentCatalogEntry> = database.read { connection ->
        val pattern = keyword?.trim()?.takeIf { it.isNotEmpty() }?.let { "%${it.lowercase()}%" }
        val filter = if (pattern == null) "" else " AND (LOWER(c.component_key) LIKE ? OR LOWER(c.title) LIKE ?)"
        val values = mutableListOf<Any?>(database.tenantId)
        if (pattern != null) { values += pattern; values += pattern }
        values += limit.coerceIn(1, 1000)
        connection.rows(
            """SELECT c.*,m.to_node_id AS model_id FROM iot_component_catalog c
               JOIN iot_node n ON n.id=c.id AND n.archived=false
               LEFT JOIN base_node_relation m ON m.from_node_id=c.id AND m.relation='MODEL'
               WHERE (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)$filter
               ORDER BY c.title,c.component_key LIMIT ?""",
            *values.toTypedArray(),
        ) { row ->
            ComponentCatalogEntry(
                row.getLong("id").toString(), row.getString("component_key"), row.getString("title"),
                row.getLong("model_id").toString(),
                database.mapper.readValue(row.getString("protocol_configuration"), AssemblyProtocolConfiguration::class.java),
            )
        }
    }

    fun get(id: String): ComponentCatalogEntry = database.read { connection -> require(connection, id.nodeId()) }

    /**
     * 新建或更新一个组件定义。标题与标识都从协议和物模型派生，只允许显式覆盖标题；
     * 更新时如果该组件已被装配实例引用，模板点位变化会通过保存装配同步到设备。
     */
    fun save(input: ComponentCatalogInput): ComponentCatalogEntry = database.transaction { connection ->
        connection.lockAggregate("iot.assembly.graph")
        val model = models.get(connection, input.modelId.nodeId())
        val definition = ThingModels.parse(model.document)
        val protocol = input.protocol
        val driver = protocol.driverId.takeIf { it.isNotBlank() } ?: throw ValidationException("请选择组件协议")
        require(protocol.protocolCode.isNotBlank()) { "协议标识不能为空" }
        protocol.properties.forEach { point ->
            val property = definition.interactions.find { it.key == point.key }
                ?: throw ValidationException("属性不在物模型中：${point.key}")
            require(!point.readAddress.isNullOrBlank() || !point.writeAddress.isNullOrBlank()) { "请填写点位地址：${point.key}" }
            require(point.readAddress.isNullOrBlank() || property.readable) { "该属性不支持读取：${point.key}" }
            require(point.writeAddress.isNullOrBlank() || property.writable) { "该属性不支持写入：${point.key}" }
        }
        val title = input.title?.trim()?.takeIf { it.isNotEmpty() } ?: "${model.title}"
        val key = componentKey("${protocol.protocolCode}-${model.key}")
        val existing = input.id?.takeUnless { it.startsWith("draft:") }?.nodeId()
        if (existing != null) database.authorize(connection, existing, "COMPONENT_DEFINITION")
        val id = existing ?: database.node(connection, "COMPONENT_DEFINITION")
        connection.execute(
            """INSERT INTO iot_component_catalog(id,component_key,title,protocol_configuration) VALUES (?,?,?,?)
               ON CONFLICT(id) DO UPDATE SET component_key=EXCLUDED.component_key,title=EXCLUDED.title,
               protocol_configuration=EXCLUDED.protocol_configuration,updated_at=${connection.nowSql}""",
            id, key, title, database.mapper.writeValueAsString(protocol),
        )
        connection.singleLink(id, model.id.nodeId(), "MODEL")
        require(connection, id)
    }

    fun delete(id: String) = database.transaction { connection ->
        connection.lockAggregate("iot.assembly.graph")
        val node = id.nodeId()
        database.authorize(connection, node, "COMPONENT_DEFINITION")
        val used = connection.rows(
            "SELECT COUNT(*) FROM iot_component_instance WHERE catalog_id=? AND archived=false", node,
        ) { it.getInt(1) }.single()
        if (used > 0) throw ValidationException("该组件仍被 $used 个产品清单或设备装配引用，请先取消勾选并保存")
        connection.execute("UPDATE iot_node SET archived=true WHERE id=?", node)
        Unit
    }

    /**
     * 装配保存时按引用补齐键、标题、物模型与协议模板。
     *
     * 客户端只勾选组件（[ComponentConfiguration.catalogId]）；实例键在组件键下取最小空闲序号，
     * 已有实例保留原序号，避免点位前缀变化导致历史和绑定对不上。
     */
    internal fun resolve(connection: Connection, values: List<ComponentConfiguration>): List<ComponentConfiguration> {
        val slots = mutableSetOf<String>()
        return values.map { value ->
            val entry = value.catalogId?.takeUnless { it.startsWith("draft:") }?.let { require(connection, it.nodeId()) }
            val key = entry?.key ?: value.key
            val instanceKey = value.instanceKey.takeIf { it.isNotBlank() } ?: nextInstanceKey(key, slots)
            val resolved = if (entry == null) value.copy(instanceKey = instanceKey) else value.copy(
                key = key, instanceKey = instanceKey, title = entry.title,
                modelId = entry.modelId, protocol = entry.protocol,
            )
            require(slots.add("${resolved.key}.${resolved.instanceKey}")) { "组件实例键不能重复" }
            resolved
        }
    }

    private fun require(connection: Connection, id: Long): ComponentCatalogEntry {
        database.authorize(connection, id, "COMPONENT_DEFINITION")
        val found = connection.rows(
            """SELECT c.*,m.to_node_id AS model_id FROM iot_component_catalog c
               LEFT JOIN base_node_relation m ON m.from_node_id=c.id AND m.relation='MODEL' WHERE c.id=?""", id,
        ) { row ->
            ComponentCatalogEntry(
                row.getLong("id").toString(), row.getString("component_key"), row.getString("title"),
                row.getLong("model_id").toString(),
                database.mapper.readValue(row.getString("protocol_configuration"), AssemblyProtocolConfiguration::class.java),
            )
        }.singleOrNull() ?: throw ValidationException("组件不存在")
        return found
    }
}

/** 同一组件键下最小的空闲序号：已有 `meter.instance1` 时新实例为 `instance2`。 */
internal fun nextInstanceKey(key: String, used: Set<String>): String {
    var index = 1
    while ("$key.instance$index" in used) index++
    return "instance$index"
}

/** 组件标识由协议与物模型派生：非法字符转下划线，保证点位前缀 `组件键.实例键.属性键` 可解析。 */
internal fun componentKey(source: String): String {
    val cleaned = source.trim().lowercase().replace(Regex("[^a-z0-9_-]+"), "_").replace(Regex("_+"), "_").trim('_', '-')
    if (cleaned.isEmpty()) return "component"
    return if (cleaned.first().isDigit()) "_$cleaned" else cleaned.take(64)
}
