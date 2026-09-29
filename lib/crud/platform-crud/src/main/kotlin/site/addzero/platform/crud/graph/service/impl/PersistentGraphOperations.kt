package site.addzero.platform.crud.graph.service.impl

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.DraftObjects
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.runtime.Internal
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.graph.assist.createsCycle
import site.addzero.platform.crud.graph.model.Graph
import site.addzero.platform.crud.graph.model.GraphQuery
import site.addzero.platform.crud.graph.service.GraphOperations
import site.addzero.platform.crud.metadata.assist.loadedNumber
import site.addzero.platform.crud.metadata.assist.toPropertyNumber
import site.addzero.platform.crud.tree.model.CrudTreeChangeParentCommand
import site.addzero.platform.crud.tree.model.CrudTreeMoveCommand
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.persistence.model.BaseNode
import site.addzero.platform.persistence.model.BaseNodeRelation
import kotlin.reflect.KClass

/** 从通用节点表和关系表读取并维护图。 */
class PersistentGraphOperations<N : BaseNode>(
    private val entityClass: KClass<N>,
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
) : GraphOperations<N> {
    private val immutableType = ImmutableType.get(entityClass.java)
    private val sortProp = immutableType.props["sort"]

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

    override suspend fun move(command: CrudTreeMoveCommand): Boolean = transaction {
        validateMoveCommand(command)
        if (command.dropType == TREE_DROP_INNER) {
            changeParentInternal(command.sourceId, command.targetId)
        } else {
            reorder(command)
        }
        true
    }

    override suspend fun changeParent(command: CrudTreeChangeParentCommand): Boolean = transaction {
        changeParentInternal(command.nodeId, command.parentId)
        true
    }

    private fun changeParentInternal(sourceId: Long, parentId: Long?) {
        val nodes = queryNodes(null)
        val source = nodes.firstOrNull { node -> node.id == sourceId }
            ?: throw ValidationException("源节点不存在：$sourceId")
        val target = parentId?.let { id ->
            nodes.firstOrNull { node -> node.id == id }
                ?: throw ValidationException("目标节点不存在：$id")
        }
        if (target != null && source.namespace != target.namespace) {
            throw ValidationException("图节点必须属于同一命名空间")
        }
        val nodeIds = nodes.mapTo(linkedSetOf(), BaseNode::id)
        val availableRelations = queryRelations(
            nodeIds,
            GraphQuery(namespace = source.namespace, relation = TREE_RELATION),
        )
        val graphVersion = availableRelations.maxOfOrNull(BaseNodeRelation::graphVersion)
            ?: DEFAULT_GRAPH_VERSION
        val relations = availableRelations.filter { relation -> relation.graphVersion == graphVersion }
        if (target != null && relations.createsCycle(sourceId, target.id)) {
            throw ValidationException("不能把节点移动到自己的子节点下")
        }
        deleteIncomingRelations(sourceId, graphVersion)
        if (target == null) {
            return
        }
        val relation = BaseNodeRelation {
            graphId = null
            this.graphVersion = graphVersion
            fromNodeId = target.id
            toNodeId = sourceId
            this.relation = TREE_RELATION
        }
        sqlClient.save(relation, SaveMode.INSERT_ONLY)
    }

    private fun validateMoveCommand(command: CrudTreeMoveCommand) {
        if (command.dropType !in TREE_DROP_TYPES) {
            throw ValidationException("不支持的树节点放置方式：${command.dropType}")
        }
        if (command.sourceId == command.targetId) {
            throw ValidationException("不能把节点移动到自身")
        }
    }

    private fun reorder(command: CrudTreeMoveCommand) {
        val property = sortProp ?: throw ValidationException("当前图节点未配置排序字段")
        val nodes = queryNodes(null)
        val source = nodes.firstOrNull { node -> node.id == command.sourceId }
            ?: throw ValidationException("源节点不存在：${command.sourceId}")
        val target = nodes.firstOrNull { node -> node.id == command.targetId }
            ?: throw ValidationException("目标节点不存在：${command.targetId}")
        if (source.namespace != target.namespace) {
            throw ValidationException("图节点必须属于同一命名空间")
        }
        val nodeIds = nodes.mapTo(linkedSetOf(), BaseNode::id)
        val relations = queryRelations(
            nodeIds,
            GraphQuery(namespace = source.namespace, relation = TREE_RELATION),
        )
        val graphVersion = relations.maxOfOrNull(BaseNodeRelation::graphVersion) ?: DEFAULT_GRAPH_VERSION
        val currentRelations = relations.filter { relation -> relation.graphVersion == graphVersion }
        val targetParentId = currentRelations.firstOrNull { relation -> relation.toNodeId == target.id }?.fromNodeId
        changeParentInternal(source.id, targetParentId)

        val siblings = nodes
            .filter { node ->
                node.namespace == source.namespace &&
                    node.id != source.id &&
                    currentRelations.firstOrNull { relation -> relation.toNodeId == node.id }?.fromNodeId == targetParentId
            }
            .sortedWith(compareBy<N> { node -> node.loadedNumber(property) ?: Long.MAX_VALUE }.thenBy(BaseNode::id))
            .toMutableList()
        var targetIndex = siblings.indexOfFirst { node -> node.id == target.id }
        if (command.dropType == TREE_DROP_AFTER) {
            targetIndex += 1
        }
        siblings.add(targetIndex.coerceIn(0, siblings.size), source)
        val updates = siblings.mapIndexed { index, node -> buildSortDraft(node.id, index + 1, property) }
        sqlClient.saveEntities(updates) {
            setMode(SaveMode.UPDATE_ONLY)
        }
    }

    @Suppress("UNCHECKED_CAST")
    private fun buildSortDraft(id: Long, sort: Int, property: ImmutableProp): N =
        Internal.produce(immutableType, null) { draft ->
            DraftObjects.set(draft, immutableType.idProp, id)
            DraftObjects.set(draft, property, sort.toPropertyNumber(property))
        } as N

    private fun queryNodes(namespace: String?): List<N> = sqlClient.createQuery(entityClass) {
        namespace?.let { value -> where(table.get<String>("namespace") eq value) }
        sortProp?.let { property -> orderBy(table.get<Any>(property).asc()) }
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

    private fun deleteIncomingRelations(sourceId: Long, graphVersion: Int) {
        sqlClient.createDelete(BaseNodeRelation::class) {
            where(table.get<Long>("graphId").isNull())
            where(table.get<Int>("graphVersion") eq graphVersion)
            where(table.get<Long>("toNodeId") eq sourceId)
            where(table.get<String>("relation") eq TREE_RELATION)
        }.execute()
    }
}

private const val DEFAULT_GRAPH_VERSION = 1
private const val TREE_DROP_INNER = "inner"
private const val TREE_DROP_AFTER = "after"
private val TREE_DROP_TYPES = setOf("before", TREE_DROP_AFTER, TREE_DROP_INNER)
private const val TREE_RELATION = "contains"
