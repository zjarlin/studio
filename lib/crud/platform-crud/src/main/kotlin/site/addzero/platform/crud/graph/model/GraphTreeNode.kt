package site.addzero.platform.crud.graph.model

import com.fasterxml.jackson.annotation.JsonUnwrapped
import site.addzero.platform.persistence.model.BaseNode

/** 关系图的树形投影；节点字段平铺以兼容旧树接口。 */
data class GraphTreeNode<N : BaseNode>(
    @get:JsonUnwrapped
    val node: N,
    val children: List<GraphTreeNode<N>> = emptyList(),
)
