package site.addzero.platform.crud.tree.model

/** 树节点拖拽移动命令。 */
data class CrudTreeMoveCommand(
    val sourceId: Long,
    val targetId: Long,
    val dropType: String,
)
