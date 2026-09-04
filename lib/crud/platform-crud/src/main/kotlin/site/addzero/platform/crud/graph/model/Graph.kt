package site.addzero.platform.crud.graph.model

import site.addzero.platform.persistence.model.BaseNode
import site.addzero.platform.persistence.model.BaseNodeRelation

/** 由节点与有向边组成的版本化关系图。 */
data class Graph<N : BaseNode>(
    val namespace: String?,
    val graphId: Long?,
    val graphVersion: Int,
    val nodes: List<N>,
    val relations: List<BaseNodeRelation>,
)
