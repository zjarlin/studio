package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.iot.model.InteractionKind
import site.addzero.iot.model.ThingInteraction
import tools.jackson.databind.node.ObjectNode

/**
 * 产品/设备的有效物模型：本体字段保持原标识，组件字段带 `组件键.实例键.` 前缀。
 *
 * 组件是可复用的单协议定义，不绑定某个产品；产品物模型因此没有自己的第二份字段，
 * 而是把成套清单里各组件的物模型按实例前缀并集导出（例如钢化炉的三色灯心跳是
 * `light.instance1.heartbeat`）。
 */
@Single
class EffectiveModelService(
    private val database: AssemblyDatabase,
    private val reader: AssemblyReader,
) {
    fun document(owner: AssemblyOwner): String {
        val view = reader.get(owner)
        val title = database.read { connection ->
            val table = if (owner.kind == AssemblyKind.DEVICE) "iot_device" else "iot_product"
            connection.rows("SELECT name FROM $table WHERE id=?", owner.id.toLong()) { it.getString(1) }.single()
        }
        val interactions = if (view.configuration.modelId == null && view.configuration.components.isEmpty()) {
            emptyList()
        } else {
            reader.plan(view).model.interactions
        }
        return effectiveModelDocument(title, interactions)
    }
}

/** 把本体与组件实例的能力合并成一份可导出的 Thing Model 文档。 */
internal fun effectiveModelDocument(title: String, interactions: List<ThingInteraction>): String {
    val root = assemblyMapper.createObjectNode()
    root.put("@context", "https://www.w3.org/2022/wot/td/v1.1")
    root.put("@type", "tm:ThingModel")
    root.put("title", title)
    interactions.forEach { definition ->
        val section = when (definition.kind) {
            InteractionKind.PROPERTY -> "properties"
            InteractionKind.ACTION -> "actions"
            InteractionKind.EVENT -> "events"
        }
        val schema = assemblyMapper.readTree(definition.schema) as ObjectNode
        root.withObject("/$section").set(definition.key, schema)
    }
    return root.toString()
}
