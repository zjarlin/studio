package site.addzero.platform.crud.graph.service

import site.addzero.platform.crud.graph.model.Graph
import site.addzero.platform.crud.graph.model.GraphQuery
import site.addzero.platform.crud.tree.model.CrudTreeChangeParentCommand
import site.addzero.platform.crud.tree.model.CrudTreeMoveCommand
import site.addzero.platform.persistence.model.BaseNode

/** 为关系图 Controller 提供通用查询与移动。 */
interface GraphOperations<N : BaseNode> {
    suspend fun findGraph(query: GraphQuery): Graph<N>

    suspend fun move(command: CrudTreeMoveCommand): Boolean

    /** 变更树节点父级；关系图实现可覆盖以支持移到根节点。 */
    suspend fun changeParent(command: CrudTreeChangeParentCommand): Boolean = move(
        CrudTreeMoveCommand(
            sourceId = command.nodeId,
            targetId = command.parentId ?: throw UnsupportedOperationException("关系图父级不能为空"),
            dropType = "inner",
        ),
    )
}
