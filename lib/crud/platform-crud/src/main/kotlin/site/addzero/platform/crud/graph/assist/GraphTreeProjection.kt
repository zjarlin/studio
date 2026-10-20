package site.addzero.platform.crud.graph.assist

import tools.jackson.core.JsonGenerator
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.SerializationContext
import tools.jackson.databind.ValueSerializer
import site.addzero.platform.web.platformObjectMapper
import site.addzero.platform.persistence.model.BaseNode
import site.addzero.platform.persistence.model.BaseNodeRelation
import site.addzero.platform.persistence.model.BaseSort
import site.addzero.platform.crud.graph.model.Graph
import site.addzero.platform.crud.graph.model.GraphTreeNode

/** 将图投影为树；类型流为空时保留全部边。 */
fun <N : BaseNode> Graph<N>.toTree(nodeTypeFlow: List<String> = emptyList()): List<GraphTreeNode<N>> {
    val normalizedFlow = nodeTypeFlow
        .flatMap { value -> value.split(',') }
        .map(String::trim)
        .filter(String::isNotEmpty)
    return if (normalizedFlow.isEmpty()) {
        toCompleteTree()
    } else {
        toTypedTree(normalizedFlow)
    }
}

/**
 * 把树节点写成扁平结构：节点字段直接展开，其余字段为 children。
 *
 * 不依赖 Jackson 的 `@JsonUnwrapped`，保证 Jackson 2/3 下形状一致。
 * 节点先按平台规则序列化成树，再逐个字段写入，因此 Long -> 字符串等规则不会丢失。
 */
class GraphTreeNodeSerializer<N : BaseNode> : ValueSerializer<GraphTreeNode<N>>() {
    override fun serialize(
        value: GraphTreeNode<N>,
        generator: JsonGenerator,
        context: SerializationContext,
    ) {
        val nodeFields = PLATFORM_MAPPER.valueToTree<JsonNode>(value.node)
        generator.writeStartObject()
        nodeFields.properties().forEach { entry ->
            generator.writeName(entry.key)
            context.writeValue(generator, entry.value)
        }
        generator.writeName(CHILDREN_PROPERTY)
        context.writeValue(generator, value.children)
        generator.writeEndObject()
    }

    private companion object {
        const val CHILDREN_PROPERTY = "children"

        /** 节点字段必须与普通响应一致，这里沿用平台的 Jackson 配置。 */
        val PLATFORM_MAPPER: ObjectMapper = platformObjectMapper()
    }
}

/** 按关键字保留命中节点及其祖先路径。 */
fun <N : BaseNode> List<GraphTreeNode<N>>.filterTree(keyword: String?): List<GraphTreeNode<N>> {
    val normalizedKeyword = keyword?.trim()?.takeIf(String::isNotEmpty) ?: return this
    fun filterNode(treeNode: GraphTreeNode<N>): GraphTreeNode<N>? {
        val children = treeNode.children.mapNotNull(::filterNode)
        val matches = treeNode.node.name.orEmpty().contains(normalizedKeyword, ignoreCase = true)
        return treeNode.takeIf { matches || children.isNotEmpty() }?.copy(children = children)
    }
    return mapNotNull(::filterNode)
}

private fun <N : BaseNode> Graph<N>.toCompleteTree(): List<GraphTreeNode<N>> {
    val nodesById = requireUniqueNodes()
    val relationsByFromNodeId = relations.groupBy(BaseNodeRelation::fromNodeId)

    fun buildNode(node: N, path: Set<Long>): GraphTreeNode<N> {
        val children = relationsByFromNodeId[node.id]
            .orEmpty()
            .mapNotNull { relation -> nodesById[relation.toNodeId] }
            .filterNot { child -> child.id in path }
            .distinctBy(BaseNode::id)
            .sortedNodes()
            .map { child -> buildNode(child, path + child.id) }
        return GraphTreeNode(node, children)
    }

    val incomingNodeIds = relations.mapTo(hashSetOf(), BaseNodeRelation::toNodeId)
    val candidates = nodes.filterNot { node -> node.id in incomingNodeIds }.sortedNodes() + nodes.sortedNodes()
    val coveredNodeIds = hashSetOf<Long>()
    return buildList {
        candidates.forEach { node ->
            if (node.id in coveredNodeIds) {
                return@forEach
            }
            val root = buildNode(node, setOf(node.id))
            root.collectNodeIds(coveredNodeIds)
            add(root)
        }
    }
}

private fun <N : BaseNode> Graph<N>.toTypedTree(nodeTypeFlow: List<String>): List<GraphTreeNode<N>> {
    val nodesById = requireUniqueNodes()
    val relationsByFromNodeId = relations.groupBy(BaseNodeRelation::fromNodeId)

    fun buildNode(node: N, flowIndex: Int, path: Set<Long>): GraphTreeNode<N> {
        if (flowIndex == nodeTypeFlow.lastIndex) {
            return GraphTreeNode(node)
        }
        val nextNodeType = nodeTypeFlow[flowIndex + 1]
        val children = relationsByFromNodeId[node.id]
            .orEmpty()
            .mapNotNull { relation -> nodesById[relation.toNodeId] }
            .filter { child -> child.nodeType == nextNodeType }
            .filterNot { child -> child.id in path }
            .distinctBy(BaseNode::id)
            .sortedNodes()
            .map { child -> buildNode(child, flowIndex + 1, path + child.id) }
        return GraphTreeNode(node, children)
    }

    val rootNodeType = nodeTypeFlow.first()
    val nestedRootNodeIds = if (nodeTypeFlow.getOrNull(1) == rootNodeType) {
        relations.mapNotNullTo(hashSetOf()) { relation ->
            val fromNode = nodesById[relation.fromNodeId] ?: return@mapNotNullTo null
            val toNode = nodesById[relation.toNodeId] ?: return@mapNotNullTo null
            toNode.id.takeIf { fromNode.nodeType == rootNodeType && toNode.nodeType == rootNodeType }
        }
    } else {
        emptySet()
    }
    return nodes
        .filter { node -> node.nodeType == rootNodeType }
        .filterNot { node -> node.id in nestedRootNodeIds }
        .sortedNodes()
        .map { node -> buildNode(node, 0, setOf(node.id)) }
}

private fun <N : BaseNode> List<N>.sortedNodes(): List<N> = sortedWith(
    compareBy<N> { node -> (node as? BaseSort)?.sort ?: Int.MAX_VALUE }
        .thenBy(BaseNode::id),
)

private fun <N : BaseNode> Graph<N>.requireUniqueNodes(): Map<Long, N> {
    val nodesById = nodes.associateBy(BaseNode::id)
    require(nodesById.size == nodes.size) { "关系图中存在重复节点编号" }
    return nodesById
}

private fun <N : BaseNode> GraphTreeNode<N>.collectNodeIds(target: MutableSet<Long>) {
    target += node.id
    children.forEach { child -> child.collectNodeIds(target) }
}
