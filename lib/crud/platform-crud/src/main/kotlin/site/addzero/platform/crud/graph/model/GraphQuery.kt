package site.addzero.platform.crud.graph.model

/** 通用关系图查询。 */
data class GraphQuery(
    val namespace: String? = null,
    val graphId: Long? = null,
    val graphVersion: Int? = null,
    val relation: String? = null,
)
