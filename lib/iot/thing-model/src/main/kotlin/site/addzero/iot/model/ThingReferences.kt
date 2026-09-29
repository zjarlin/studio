package site.addzero.iot.model

import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ObjectNode
import java.net.URI

/** The host supplies already authorized, pinned documents; no network IO occurs here. */
fun interface ThingModelRepository {
    fun document(uri: String): String?
}

object ThingReferences {
    fun resolve(document: String, repository: ThingModelRepository): ThingDefinition =
        ThingModels.parse(resolveDocument(modelMapper.readTree(document), repository, linkedSetOf()).toString())

    private fun resolveDocument(node: JsonNode, repository: ThingModelRepository, visiting: MutableSet<String>): JsonNode {
        require(visiting.size < 32) { "物模型引用层级过深" }
        require(node is ObjectNode) { "物模型必须是 JSON 对象" }
        val root = node.deepCopy()
        val baseUri = root["id"]?.stringValue()
        var merged = modelMapper.createObjectNode()
        root["links"]?.filter { it["rel"]?.stringValue() == "tm:extends" }?.forEach { link ->
            val reference = reference(baseUri, link["href"].stringValue())
            require(visiting.add(reference)) { "物模型引用成环：$reference" }
            val inherited = requireNotNull(repository.document(reference)) { "缺少物模型引用：$reference" }
            merged = merge(merged, resolveDocument(modelMapper.readTree(inherited), repository, visiting) as ObjectNode)
            visiting.remove(reference)
        }
        merged = merge(merged, root)
        return resolveNodes(merged, merged, baseUri, repository, visiting)
    }

    private fun resolveNodes(node: JsonNode, root: JsonNode, baseUri: String?, repository: ThingModelRepository, visiting: MutableSet<String>): JsonNode {
        if (node.isArray) return modelMapper.createArrayNode().also { array -> node.forEach { array.add(resolveNodes(it, root, baseUri, repository, visiting)) } }
        if (node !is ObjectNode) return node
        val ref = node["tm:ref"]?.stringValue()
        val source = if (ref != null) {
            val full = reference(baseUri, ref)
            require(visiting.size < 32 && visiting.add(full)) { "物模型引用成环或层级过深：$full" }
            val documentUri = full.substringBefore('#')
            val targetDocument = if (ref.startsWith('#') || documentUri == baseUri) root else
                modelMapper.readTree(requireNotNull(repository.document(documentUri)) { "缺少物模型引用：$documentUri" })
            val pointer = full.substringAfter('#', "")
            val target = if (pointer.isEmpty()) targetDocument else targetDocument.at(pointer)
            require(target is ObjectNode) { "物模型引用目标不存在或不是对象：$full" }
            val overlay = node.deepCopy().also { it.remove("tm:ref") }
            val result = merge(resolveNodes(target, targetDocument, documentUri, repository, visiting) as ObjectNode, overlay)
            visiting.remove(full)
            result
        } else node
        return modelMapper.createObjectNode().also { result ->
            source.properties().forEach { result.set(it.key, resolveNodes(it.value, root, baseUri, repository, visiting)) }
        }
    }

    private fun reference(base: String?, ref: String): String = if (base == null || ref.startsWith('#')) ref else URI(base).resolve(ref).toString()

    private fun merge(base: ObjectNode, overlay: ObjectNode): ObjectNode = base.deepCopy().also { target ->
        overlay.properties().forEach { (key, value) ->
            val existing = target[key]
            target.set(key, if (existing is ObjectNode && value is ObjectNode) merge(existing, value) else value)
        }
    }
}
