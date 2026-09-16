package site.addzero.iot.model

import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ObjectNode

data class ThingEndpoint(
    val kind: InteractionKind,
    val key: String,
    val href: String,
    val operations: List<String>,
    val contentType: String = "application/json",
    val subprotocol: String? = null,
)

data class ThingInstanceLink(val href: String, val relation: String = "item", val title: String? = null)

/** Instantiate the standard template with endpoints and security supplied by the host. */
object ThingDescriptions {
    fun create(
        model: ThingDefinition,
        id: String,
        title: String,
        endpoints: List<ThingEndpoint>,
        securityDefinitions: String,
        security: List<String>,
        links: List<ThingInstanceLink> = emptyList(),
    ): ThingDefinition {
        require(model.kind == ThingDocumentKind.MODEL) { "只能从 Thing Model 创建设备描述" }
        require(id.isNotBlank() && title.isNotBlank() && security.isNotEmpty()) { "设备描述必须提供标识、名称和安全方案" }
        val root = modelMapper.readTree(model.document) as ObjectNode
        root.put("id", id)
        root.put("title", title)
        val originalType = root.remove("@type")
        val types = if (originalType?.isArray == true) originalType.toList() else listOfNotNull(originalType)
        val retainedTypes = types.filter { it.stringValue() != "tm:ThingModel" }
        if (retainedTypes.isNotEmpty()) root.set("@type", modelMapper.valueToTree<JsonNode>(retainedTypes))
        root.remove("tm:optional")
        root.set("securityDefinitions", modelMapper.readTree(securityDefinitions))
        root.set("security", modelMapper.valueToTree<JsonNode>(security))
        root.remove("links")
        val standardLinks = modelMapper.readTree(model.document)["links"]?.filter {
            !it["rel"]?.stringValue().orEmpty().startsWith("tm:")
        }.orEmpty()
        val instanceLinks = links.map { link -> modelMapper.createObjectNode().also {
            it.put("href", link.href)
            it.put("rel", link.relation)
            link.title?.let { title -> it.put("title", title) }
        } }
        val typeLink = model.id?.let { modelMapper.createObjectNode().put("href", it).put("rel", "type") }
        val allLinks = standardLinks.filter { it["rel"]?.stringValue() != "type" } + instanceLinks + listOfNotNull(typeLink)
        if (allLinks.isNotEmpty()) root.set("links", modelMapper.valueToTree<JsonNode>(allLinks))
        endpoints.groupBy { it.kind to it.key }.forEach { (target, bindings) ->
            val section = when (target.first) {
                InteractionKind.PROPERTY -> "properties"
                InteractionKind.ACTION -> "actions"
                InteractionKind.EVENT -> "events"
            }
            val definition = root[section]?.get(target.second)
            require(definition is ObjectNode) { "绑定引用的能力不存在：${target.second}" }
            val forms = bindings.map { binding -> modelMapper.createObjectNode().also {
                it.put("href", binding.href)
                it.put("contentType", binding.contentType)
                binding.subprotocol?.let { protocol -> it.put("subprotocol", protocol) }
                it.set("op", modelMapper.valueToTree<JsonNode>(binding.operations))
            } }
            definition.set("forms", modelMapper.valueToTree<JsonNode>(forms))
        }
        require(!root.toString().contains(Regex("\\{\\{[^}]+}}"))) { "设备描述仍包含未绑定的模板参数" }
        return ThingModels.parse(root.toString())
    }
}
