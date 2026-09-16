package site.addzero.iot.model

import org.eclipse.ditto.json.JsonFactory
import org.eclipse.ditto.wot.model.ThingDescription
import org.eclipse.ditto.wot.model.ThingModel
import tools.jackson.databind.JsonNode

/** Thin standard-model boundary. Original extension fields remain in the stored document. */
object ThingModels {
    fun parse(document: String): ThingDefinition {
        require(document.length <= 2_000_000) { "物模型文档不能超过 2 MB" }
        val node = modelMapper.readTree(document)
        require(node?.isObject == true) { "物模型必须是 JSON 对象" }
        val type = node["@type"]
        val template = (type?.isString == true && type.stringValue() == "tm:ThingModel") ||
            (type?.isArray == true && type.any { it.stringValue() == "tm:ThingModel" })
        val kind = if (template) ThingDocumentKind.MODEL else ThingDocumentKind.DESCRIPTION
        validateStandard(node, kind)
        val json = JsonFactory.newObject(document)
        if (template) ThingModel.fromJson(json).toJson() else ThingDescription.fromJson(json).toJson()
        val interactions = InteractionKind.entries.flatMap { interactionKind ->
            val section = when (interactionKind) {
                InteractionKind.PROPERTY -> "properties"
                InteractionKind.ACTION -> "actions"
                InteractionKind.EVENT -> "events"
            }
            node[section]?.properties()?.map { field ->
                val definition = field.value
                ThingInteraction(
                    field.key, definition["title"]?.stringValue() ?: field.key, interactionKind,
                    definition.toString(),
                    readable = interactionKind == InteractionKind.PROPERTY && definition["writeOnly"]?.booleanValue() != true,
                    writable = interactionKind == InteractionKind.PROPERTY && definition["readOnly"]?.booleanValue() != true,
                    unit = definition["unit"]?.stringValue(),
                    inputSchema = definition["input"]?.toString(),
                    outputSchema = (if (interactionKind == InteractionKind.EVENT) definition["data"] else definition["output"])?.toString(),
                )
            }.orEmpty()
        }
        val links = node["links"]?.filter { it["rel"]?.stringValue() == "tm:submodel" }
            ?.map { ThingModelLink(it["href"].stringValue(), it["instanceName"]?.stringValue()) }.orEmpty()
        return ThingDefinition(node["id"]?.stringValue(), node["title"]?.stringValue().orEmpty(), kind,
            node.toString(), interactions, links)
    }

    fun compose(core: ThingDefinition?, components: List<ThingComponent>): EffectiveThing {
        require(components.map { it.prefix }.distinct().size == components.size) { "组件实例键不能重复" }
        val interactions = core?.interactions.orEmpty() + components.flatMap { component ->
            component.model.interactions.map { it.copy(key = "${component.prefix}.${it.key}") }
        }
        require(interactions.map { it.kind to it.key }.distinct().size == interactions.size) { "组合后的能力标识冲突" }
        return EffectiveThing(interactions)
    }

    fun validateValue(schema: String, value: Any?) {
        val input = modelMapper.valueToTree<JsonNode>(value)
        validateSchema(schema, input)
    }
}
