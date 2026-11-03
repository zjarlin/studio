package site.addzero.biz.iot.device
import site.addzero.iot.driver.*

import site.addzero.biz.iot.device.generated.dto.DeviceTopologyNodeSaveInput
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.model.BaseNodeRelation
import site.addzero.util.str.optionalTrim

internal fun DeviceTopologyNodeSaveInput.parseDeviceIds(): Set<Long> = deviceIds.optionalTrim()
    ?.split(',')
    .orEmpty()
    .mapNotNull { rawValue ->
        val value = rawValue.optionalTrim() ?: return@mapNotNull null
        value.toLongOrNull() ?: throw ValidationException("设备 ID 格式不正确：$value")
    }
    .toSet()

internal fun String?.requiredParentDeviceId(): Long {
    val text = optionalTrim() ?: return ROOT_PARENT_DEVICE_ID
    val value = text.toLongOrNull() ?: throw ValidationException("父设备 ID 格式不正确：$text")
    if (value < ROOT_PARENT_DEVICE_ID) {
        throw ValidationException("父设备 ID 格式不正确：$text")
    }
    return value
}

internal fun resolveTopologyNodeRulePlanId(requestedRulePlanId: Long?, nodeRulePlanId: Long?): Long {
    val resolvedNodeRulePlanId = nodeRulePlanId.requiredRulePlanId()
    val resolvedRequestedRulePlanId = requestedRulePlanId?.requiredRulePlanId() ?: return resolvedNodeRulePlanId
    if (resolvedRequestedRulePlanId != resolvedNodeRulePlanId) {
        throw ValidationException("规则方案 ID 与供电拓扑节点所属方案不一致")
    }
    return resolvedNodeRulePlanId
}

internal fun List<BaseNodeRelation>.resolveTopologyRelationIdsToDelete(
    deviceId: Long,
    parentDeviceId: Long?,
): Set<Long> {
    val relationIdsToDelete = linkedSetOf<Long>()
    val selectedIncomingRelations = this
        .filter { relation -> relation.topologyToDeviceId() == deviceId }
        .filter { relation -> parentDeviceId == null || relation.topologyFromDeviceId() == parentDeviceId }
    if (parentDeviceId != null && selectedIncomingRelations.isEmpty()) {
        throw ValidationException("指定父级下不存在该供电拓扑节点")
    }
    selectedIncomingRelations.mapTo(relationIdsToDelete, BaseNodeRelation::id)
    if (hasIncomingRelationsOutsideDelete(deviceId, relationIdsToDelete)) {
        return relationIdsToDelete
    }
    collectOrphanTopologyRelationIds(
        deviceId = deviceId,
        relationIdsToDelete = relationIdsToDelete,
        visitedDeviceIds = mutableSetOf(),
    )
    return relationIdsToDelete
}

internal fun List<BaseNodeRelation>.resolveDetachedTopologyDeviceIds(
    deviceId: Long,
    parentDeviceId: Long?,
    relationIdsToDelete: Set<Long>,
): Set<Long> {
    if (parentDeviceId != null && relationIdsToDelete.isEmpty()) {
        return emptySet()
    }
    if (
        parentDeviceId != null &&
        none { relation ->
            relation.id in relationIdsToDelete &&
                relation.topologyFromDeviceId() == parentDeviceId &&
                relation.topologyToDeviceId() == deviceId
        }
    ) {
        return emptySet()
    }
    val detachedDeviceIds = linkedSetOf<Long>()
    collectDetachedTopologyDeviceIds(
        deviceId = deviceId,
        relationIdsToDelete = relationIdsToDelete,
        detachedDeviceIds = detachedDeviceIds,
        visitedDeviceIds = mutableSetOf(),
    )
    return detachedDeviceIds
}

private fun List<BaseNodeRelation>.collectDetachedTopologyDeviceIds(
    deviceId: Long,
    relationIdsToDelete: Set<Long>,
    detachedDeviceIds: MutableSet<Long>,
    visitedDeviceIds: MutableSet<Long>,
) {
    if (!visitedDeviceIds.add(deviceId) || hasIncomingRelationsOutsideDelete(deviceId, relationIdsToDelete)) {
        return
    }
    detachedDeviceIds += deviceId
    filter { relation -> relation.id in relationIdsToDelete && relation.topologyFromDeviceId() == deviceId }
        .forEach { relation ->
            val childDeviceId = relation.topologyToDeviceId()
            collectDetachedTopologyDeviceIds(
                deviceId = childDeviceId,
                relationIdsToDelete = relationIdsToDelete,
                detachedDeviceIds = detachedDeviceIds,
                visitedDeviceIds = visitedDeviceIds,
            )
        }
}

private fun List<BaseNodeRelation>.collectOrphanTopologyRelationIds(
    deviceId: Long,
    relationIdsToDelete: MutableSet<Long>,
    visitedDeviceIds: MutableSet<Long>,
) {
    if (!visitedDeviceIds.add(deviceId)) {
        return
    }
    filter { relation -> relation.topologyFromDeviceId() == deviceId }.forEach { relation ->
        relationIdsToDelete += relation.id
        val childDeviceId = relation.topologyToDeviceId()
        val hasOtherParent = hasIncomingRelationsOutsideDelete(childDeviceId, relationIdsToDelete)
        if (hasOtherParent) {
            return@forEach
        }
        filter { incomingRelation -> incomingRelation.topologyToDeviceId() == childDeviceId }
            .mapTo(relationIdsToDelete, BaseNodeRelation::id)
        collectOrphanTopologyRelationIds(childDeviceId, relationIdsToDelete, visitedDeviceIds)
    }
}

private fun List<BaseNodeRelation>.hasIncomingRelationsOutsideDelete(
    deviceId: Long,
    relationIdsToDelete: Set<Long>,
): Boolean = any { relation ->
    relation.id !in relationIdsToDelete && relation.topologyToDeviceId() == deviceId
}

internal fun BaseNodeRelation.topologyFromDeviceId(): Long = fromNodeId

internal fun BaseNodeRelation.topologyToDeviceId(): Long = toNodeId

internal fun Long?.requiredRulePlanId(): Long {
    val value = this ?: throw ValidationException("规则方案 ID 不能为空")
    if (value <= 0) {
        throw ValidationException("规则方案 ID 格式不正确：$value")
    }
    return value
}

internal fun String?.toTopologyRelation(): String = optionalTrim() ?: DEFAULT_TOPOLOGY_RELATION

internal const val DEFAULT_TOPOLOGY_RELATION = "inclusion"
internal const val ROOT_PARENT_DEVICE_ID = 0L
