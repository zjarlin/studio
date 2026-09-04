package site.addzero.platform.crud.graph.service.impl

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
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
        changeParentInternal(command.sourceId, command.targetId)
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
        if (command.dropType != TREE_DROP_INNER) {
            throw ValidationException("关系图移动仅支持 inner")
        }
        if (command.sourceId == command.targetId) {
            throw ValidationException("不能把节点移动到自身")
        }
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
private const val TREE_RELATION = "contains"
