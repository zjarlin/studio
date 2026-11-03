package site.addzero.biz.iot.device
import site.addzero.iot.driver.*


import site.addzero.biz.iot.device.generated.entity.*
import site.addzero.biz.iot.device.generated.dto.DeviceTopologyTreeGraph
import site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput
import site.addzero.platform.persistence.loaded
import site.addzero.platform.persistence.model.BaseNodeRelation

internal fun DeviceTopologyTreeGraph.toDeviceTreeNodes(
    categoryType: PowerTopologyCategoryType?,
    keyword: String?,
): List<DeviceTreeNodeOutput> = toFilteredDeviceTreeNodes(
    categoryTypes = categoryType?.let(::setOf),
    keyword = keyword,
    includeDescendants = true,
    selectableCategoryTypes = null,
)

internal fun DeviceTopologyTreeGraph.toSelectableParentTreeNodes(
    categoryType: PowerTopologyCategoryType?,
    keyword: String?,
    hierarchyConfig: TopologyHierarchyConfig = TopologyHierarchyConfig.DEFAULT,
): List<DeviceTreeNodeOutput> {
    val selectableParentCategoryTypes = categoryType.toSelectableParentCategoryTypes(hierarchyConfig)
    if (selectableParentCategoryTypes.isEmpty()) {
        return emptyList()
    }
    return toFilteredDeviceTreeNodes(
        categoryTypes = selectableParentCategoryTypes,
        keyword = keyword,
        includeDescendants = false,
        selectableCategoryTypes = selectableParentCategoryTypes,
    )
}

private fun DeviceTopologyTreeGraph.toFilteredDeviceTreeNodes(
    categoryTypes: Set<PowerTopologyCategoryType>?,
    keyword: String?,
    includeDescendants: Boolean,
    selectableCategoryTypes: Set<PowerTopologyCategoryType>?,
): List<DeviceTreeNodeOutput> {
    val deviceMap = linkedMapOf<Long, IotDevice>()
    devices.forEach { device -> deviceMap[device.id] = device }
    if (deviceMap.isEmpty()) {
        return emptyList()
    }

    val sortedRelations = relations
        .filter { relation -> relation.fromNodeId in deviceMap && relation.toNodeId in deviceMap }
        .sortedWith(
            compareBy<BaseNodeRelation>(
                BaseNodeRelation::fromNodeId,
                { relation -> deviceMap[relation.toNodeId].categoryTypeOrder() },
                { relation -> deviceMap[relation.toNodeId]?.loadedName().orEmpty() },
                BaseNodeRelation::toNodeId,
                BaseNodeRelation::id,
            ),
        )
    val parentRelations = sortedRelations.groupBy(BaseNodeRelation::fromNodeId)
    val childRelations = sortedRelations.groupBy(BaseNodeRelation::toNodeId)
    val visibleDeviceIds = resolveVisibleDeviceIds(
        deviceMap = deviceMap,
        parentRelations = parentRelations,
        childRelations = childRelations,
        categoryTypes = categoryTypes,
        keyword = keyword,
        includeDescendants = includeDescendants,
    )
    if (visibleDeviceIds.isEmpty()) {
        return emptyList()
    }

    val rootDeviceIds = visibleDeviceIds
        .filter { deviceId ->
            childRelations[deviceId].orEmpty()
                .none { relation -> relation.fromNodeId in visibleDeviceIds }
        }
        .ifEmpty { visibleDeviceIds.toList() }
        .sortedWith(compareDeviceIds(deviceMap))
    return rootDeviceIds.mapNotNull { deviceId ->
        deviceMap[deviceId]?.toDeviceTreeNode(
            parentNodeId = null,
            parentDeviceId = null,
            pathDeviceIds = emptyList(),
            ancestorBreadcrumbs = emptyList(),
            parentRelations = parentRelations,
            visibleDeviceIds = visibleDeviceIds,
            deviceMap = deviceMap,
            selectableCategoryTypes = selectableCategoryTypes,
        )
    }
}

private fun resolveVisibleDeviceIds(
    deviceMap: Map<Long, IotDevice>,
    parentRelations: Map<Long, List<BaseNodeRelation>>,
    childRelations: Map<Long, List<BaseNodeRelation>>,
    categoryTypes: Set<PowerTopologyCategoryType>?,
    keyword: String?,
    includeDescendants: Boolean,
): Set<Long> {
    if (categoryTypes == null && keyword == null) {
        return deviceMap.keys
    }
    val matchedDeviceIds = deviceMap.values
        .filter { device -> device.matchesTreeFilter(categoryTypes, keyword) }
        .mapTo(linkedSetOf(), IotDevice::id)
    if (matchedDeviceIds.isEmpty()) {
        return emptySet()
    }

    val visibleDeviceIds = linkedSetOf<Long>().apply { addAll(matchedDeviceIds) }
    val ancestorQueue = ArrayDeque(matchedDeviceIds)
    while (ancestorQueue.isNotEmpty()) {
        val deviceId = ancestorQueue.removeFirst()
        childRelations[deviceId].orEmpty()
            .map(BaseNodeRelation::fromNodeId)
            .forEach { parentDeviceId ->
                if (visibleDeviceIds.add(parentDeviceId)) {
                    ancestorQueue.addLast(parentDeviceId)
                }
            }
    }
    if (includeDescendants) {
        val descendantQueue = ArrayDeque(matchedDeviceIds)
        while (descendantQueue.isNotEmpty()) {
            val deviceId = descendantQueue.removeFirst()
            parentRelations[deviceId].orEmpty()
                .map(BaseNodeRelation::toNodeId)
                .forEach { childDeviceId ->
                    if (visibleDeviceIds.add(childDeviceId)) {
                        descendantQueue.addLast(childDeviceId)
                    }
                }
        }
    }
    return visibleDeviceIds
}

private fun IotDevice.toDeviceTreeNode(
    parentNodeId: String?,
    parentDeviceId: Long?,
    pathDeviceIds: List<Long>,
    ancestorBreadcrumbs: List<String>,
    parentRelations: Map<Long, List<BaseNodeRelation>>,
    visibleDeviceIds: Set<Long>,
    deviceMap: Map<Long, IotDevice>,
    selectableCategoryTypes: Set<PowerTopologyCategoryType>?,
): DeviceTreeNodeOutput {
    val currentPathDeviceIds = pathDeviceIds + id
    val nodeId = currentPathDeviceIds.toDeviceTreeNodeId()
    val currentCategories = loadedCategories()
    val currentCategoryType = powerTopologyCategoryTypeOrNull()
    val nodeName = loadedName()
    val breadcrumbs = ancestorBreadcrumbs + nodeName
    val children = if (id in pathDeviceIds) {
        emptyList()
    } else {
        parentRelations[id].orEmpty()
            .filter { relation -> relation.toNodeId in visibleDeviceIds }
            .mapNotNull { relation -> deviceMap[relation.toNodeId] }
            .map { childDevice ->
                childDevice.toDeviceTreeNode(
                    parentNodeId = nodeId,
                    parentDeviceId = id,
                    pathDeviceIds = currentPathDeviceIds,
                    ancestorBreadcrumbs = breadcrumbs,
                    parentRelations = parentRelations,
                    visibleDeviceIds = visibleDeviceIds,
                    deviceMap = deviceMap,
                    selectableCategoryTypes = selectableCategoryTypes,
                )
            }
    }
    return DeviceTreeNodeOutput(
        id = nodeId,
        pid = parentNodeId,
        name = nodeName,
        deviceId = id,
        parentDeviceId = parentDeviceId,
        categories = currentCategories,
        canDeleteFlag = currentCategoryType != null,
        canAddRuleFlag = currentCategoryType in POWER_RULE_TARGET_CATEGORY_TYPES,
        selectable = selectableCategoryTypes == null || currentCategoryType in selectableCategoryTypes,
        deviceKey = loaded("deviceKey", IotDevice::deviceKey),
        serialNumber = loaded("serialNumber", IotDevice::serialNumber),
        deviceWorkStatus = null,
        limitCurrent = loaded("topologyLimitCurrent", IotDevice::topologyLimitCurrent),
        address = loaded("address", IotDevice::address),
        breadcrumbs = breadcrumbs,
        breadcrumbIds = currentPathDeviceIds,
        children = children,
    )
}

private fun IotDevice.matchesTreeFilter(
    expectedCategoryTypes: Set<PowerTopologyCategoryType>?,
    keyword: String?,
): Boolean {
    val categoryType = powerTopologyCategoryTypeOrNull()
    if (expectedCategoryTypes != null && categoryType !in expectedCategoryTypes) {
        return false
    }
    val value = keyword ?: return true
    return listOfNotNull(
        loaded("name", IotDevice::name),
        loaded("deviceKey", IotDevice::deviceKey),
        loaded("serialNumber", IotDevice::serialNumber),
        categoryType?.code,
        categoryType?.desc,
    ).any { candidate -> candidate.contains(value, ignoreCase = true) }
}

/** 可选上级来自可配置 predicate，不再硬编码上下级关系。 */
private fun PowerTopologyCategoryType?.toSelectableParentCategoryTypes(
    hierarchyConfig: TopologyHierarchyConfig,
): Set<PowerTopologyCategoryType> {
    val childCode = this?.code ?: return POWER_RULE_TARGET_CATEGORY_TYPES
    return hierarchyConfig.allowedParentNodeTypes(childCode)
        .mapNotNull(PowerTopologyCategoryType::fromCode)
        .toSet()
}

private fun IotDevice.loadedCategories(): List<IotDeviceCategory> =
    loaded("categories", IotDevice::categories).orEmpty()

private fun IotDevice.loadedName(): String = loaded("name", IotDevice::name).orEmpty()

private fun IotDevice?.categoryTypeOrder(): Int {
    val categoryType = this?.powerTopologyCategoryTypeOrNull() ?: return Int.MAX_VALUE
    return PowerTopologyCategoryType.entries.indexOf(categoryType).takeIf { index -> index >= 0 } ?: Int.MAX_VALUE
}

private fun compareDeviceIds(deviceMap: Map<Long, IotDevice>): Comparator<Long> = compareBy(
    { deviceId -> deviceMap[deviceId].categoryTypeOrder() },
    { deviceId -> deviceMap[deviceId]?.loadedName().orEmpty() },
    { deviceId -> deviceId },
)

private fun List<Long>.toDeviceTreeNodeId(): String = joinToString(prefix = DEVICE_TREE_NODE_ID_PREFIX, separator = "/")

private const val DEVICE_TREE_NODE_ID_PREFIX = "device:"
