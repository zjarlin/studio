package site.addzero.platform.crud

import com.fasterxml.jackson.annotation.JsonUnwrapped
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.*
import site.addzero.platform.persistence.model.BaseNode
import site.addzero.platform.persistence.model.BaseNodeRelation
import kotlin.reflect.KClass

/** 通用关系图查询。 */
data class GraphQuery(
    val namespace: String? = null,
    val graphId: Long? = null,
    val graphVersion: Int? = null,
    val relation: String? = null,
)

/** 由节点与有向边组成的版本化关系图。 */
data class Graph<N : BaseNode>(
    val namespace: String?,
    val graphId: Long?,
    val graphVersion: Int,
    val nodes: List<N>,
    val relations: List<BaseNodeRelation>,
)

/** 关系图的树形投影；节点字段平铺以兼容旧树接口。 */
data class GraphTreeNode<N : BaseNode>(
    @get:JsonUnwrapped
    val node: N,
    val children: List<GraphTreeNode<N>> = emptyList(),
)

/** 为关系图 Controller 提供通用查询。 */
interface GraphOperations<N : BaseNode> {
    suspend fun findGraph(query: GraphQuery): Graph<N>
}

/** 从通用节点表和关系表读取图。 */
class JimmerGraphOperations<N : BaseNode>(
    private val entityClass: KClass<N>,
    private val sqlClient: KSqlClient,
) : GraphOperations<N> {
    override suspend fun findGraph(query: GraphQuery): Graph<N> = withContext(Dispatchers.IO) {
        val nodes = queryNodes(query.namespace)
        val nodeIds = nodes.mapTo(linkedSetOf(), BaseNode::id)
        val availableRelations = queryRelations(nodeIds, query)
        val resolvedVersion = query.graphVersion
            ?: availableRelations.maxOfOrNull(BaseNodeRelation::graphVersion)
            ?: DEFAULT_GRAPH_VERSION
        val relations = availableRelations.filter { relation -> relation.graphVersion == resolvedVersion }
        Graph(
            namespace = query.namespace,
            graphId = query.graphId,
            graphVersion = resolvedVersion,
            nodes = nodes,
            relations = relations,
        )
    }

    private fun queryNodes(namespace: String?): List<N> = sqlClient.createQuery(entityClass) {
        namespace?.let { value -> where(table.get<String>("namespace") eq value) }
        orderBy(table.get<Long>("id").asc())
        select(table)
    }.execute()

    private fun queryRelations(
        nodeIds: Set<Long>,
        query: GraphQuery,
    ): List<BaseNodeRelation> {
        if (nodeIds.isEmpty()) {
            return emptyList()
        }
        return sqlClient.createQuery(BaseNodeRelation::class) {
            where(table.get<Long>("fromNodeId") valueIn nodeIds)
            where(table.get<Long>("toNodeId") valueIn nodeIds)
            if (query.graphId == null) {
                where(table.get<Long>("graphId").isNull())
            } else {
                where(table.get<Long>("graphId") eq query.graphId)
            }
            query.graphVersion?.let { value -> where(table.get<Int>("graphVersion") eq value) }
            query.relation?.let { value -> where(table.get<String>("relation") eq value) }
            orderBy(table.get<Int>("graphVersion").desc(), table.get<Long>("id").asc())
            select(table)
        }.execute()
    }
}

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
            .map { child -> buildNode(child, path + child.id) }
        return GraphTreeNode(node, children)
    }

    val incomingNodeIds = relations.mapTo(hashSetOf(), BaseNodeRelation::toNodeId)
    val candidates = nodes.filterNot { node -> node.id in incomingNodeIds } + nodes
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
        .map { node -> buildNode(node, 0, setOf(node.id)) }
}

private fun <N : BaseNode> Graph<N>.requireUniqueNodes(): Map<Long, N> {
    val nodesById = nodes.associateBy(BaseNode::id)
    require(nodesById.size == nodes.size) { "关系图中存在重复节点编号" }
    return nodesById
}

private fun <N : BaseNode> GraphTreeNode<N>.collectNodeIds(target: MutableSet<Long>) {
    target += node.id
    children.forEach { child -> child.collectNodeIds(target) }
}

private const val DEFAULT_GRAPH_VERSION = 1
