package site.addzero.platform.crud.tree.model

/** 树节点面包屑。 */
data class CrudTreeBreadcrumb<E : Any>(
    val nodeId: Long,
    val nodes: List<E>,
    val breadcrumbText: String,
)
