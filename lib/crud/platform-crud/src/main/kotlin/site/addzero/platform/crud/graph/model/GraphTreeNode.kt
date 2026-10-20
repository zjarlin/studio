package site.addzero.platform.crud.graph.model

import tools.jackson.databind.annotation.JsonSerialize
import site.addzero.platform.crud.graph.assist.GraphTreeNodeSerializer
import site.addzero.platform.persistence.model.BaseNode

/**
 * 关系图的树形投影；节点字段平铺以兼容旧树接口。
 *
 * 旧实现依赖 Jackson 2 注解 `@JsonUnwrapped`，运行时实际使用 Jackson 3，
 * 该注解在平台侧 mapper 上不生效，树接口因此输出 `{ node: {...}, children: [...] }`，
 * 前端读不到 `id`/`name` 导致分类树空白。这里改为显式展开，形状与注解无关。
 */
@JsonSerialize(using = GraphTreeNodeSerializer::class)
data class GraphTreeNode<N : BaseNode>(
    val node: N,
    val children: List<GraphTreeNode<N>> = emptyList(),
)
