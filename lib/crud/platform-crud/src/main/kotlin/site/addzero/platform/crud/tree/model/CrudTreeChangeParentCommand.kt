package site.addzero.platform.crud.tree.model

/** 树节点父级变更命令。 */
data class CrudTreeChangeParentCommand(
    val nodeId: Long,
    val parentId: Long?,
)
