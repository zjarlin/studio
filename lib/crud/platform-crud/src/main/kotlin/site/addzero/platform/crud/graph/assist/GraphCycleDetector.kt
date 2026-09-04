package site.addzero.platform.crud.graph.assist

import site.addzero.platform.persistence.model.BaseNodeRelation

internal fun List<BaseNodeRelation>.createsCycle(sourceId: Long, targetId: Long): Boolean {
    val children = groupBy(BaseNodeRelation::fromNodeId)
    val visited = hashSetOf<Long>()
    val pending = ArrayDeque<Long>()
    pending += sourceId
    while (pending.isNotEmpty()) {
        val nodeId = pending.removeFirst()
        if (!visited.add(nodeId)) {
            continue
        }
        if (nodeId == targetId) {
            return true
        }
        children[nodeId].orEmpty().forEach { relation -> pending += relation.toNodeId }
    }
    return false
}
