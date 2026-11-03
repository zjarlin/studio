package site.addzero.biz.iot.device.generated.service
import site.addzero.iot.driver.*

import site.addzero.biz.iot.device.*


import site.addzero.biz.iot.device.generated.entity.*
import site.addzero.biz.iot.device.generated.dto.DeviceTopologyNodeSaveInput
import site.addzero.biz.iot.device.generated.dto.DeviceTopologyTreeGraph
import site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput
import site.addzero.biz.iot.device.generated.dto.FastTopologyInput
import site.addzero.biz.iot.device.generated.dto.IotDeviceTopologyGraphOutput
import site.addzero.biz.iot.device.generated.dto.IotDeviceTopologyNodeOutput
import site.addzero.biz.iot.device.generated.service.IotDeviceTopologyService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.AssociatedSaveMode
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.babyfish.jimmer.sql.kt.ast.expression.ne
import org.babyfish.jimmer.sql.kt.ast.expression.or
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.persistence.model.*
import site.addzero.util.str.optionalTrim

/** 供电拓扑规则方案解析器。 */
fun interface DeviceTopologyRulePlanResolver {
    fun enabledRulePlanId(): Long?
}

/** 基于 Jimmer 的 IoT 设备拓扑查询服务。 */
@Single
class IotDeviceTopologyServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val rulePlanResolvers: List<DeviceTopologyRulePlanResolver>,
    private val hierarchyConfig: TopologyHierarchyConfigPort = object : TopologyHierarchyConfigPort {},
) : IotDeviceTopologyService {
    override suspend fun findTopology(
        deviceId: Long?,
        depth: Int?,
        keyword: String?,
    ): IotDeviceTopologyGraphOutput = withContext(Dispatchers.IO) {
        val normalizedKeyword = keyword?.trim()?.takeIf(String::isNotEmpty)
        if (deviceId == null && normalizedKeyword == null) {
            val relations = queryDefaultTopology()
            val nodeIds = relations.flatMapTo(linkedSetOf()) { relation ->
                listOf(relation.fromNodeId, relation.toNodeId)
            }
            return@withContext queryDevicesByIds(nodeIds).toTopologyResponse(relations)
        }
        val roots = queryRootDevices(deviceId, normalizedKeyword)
        queryDescendantTopology(
            roots = roots,
            depth = depth?.coerceAtLeast(0) ?: DEFAULT_TOPOLOGY_DEPTH,
        )
    }

    override suspend fun findTopologyTree(
        rulePlanId: Long?,
        categoryType: String?,
        selectParentMode: Boolean,
        keyword: String?,
        relation: String?,
    ): List<DeviceTreeNodeOutput> = withContext(Dispatchers.IO) {
        val resolvedRulePlanId = resolveRulePlanId(rulePlanId)
        val normalizedCategoryType = categoryType.toPowerTopologyCategoryType()
        val normalizedKeyword = keyword.optionalTrim()
        val graph = queryTopologyTreeGraph(
            rulePlanId = resolvedRulePlanId,
            relation = relation.optionalTrim(),
        )
        if (selectParentMode) {
            graph.toSelectableParentTreeNodes(normalizedCategoryType, normalizedKeyword, hierarchyConfig.load())
        } else {
            graph.toDeviceTreeNodes(normalizedCategoryType, normalizedKeyword)
        }
    }

    override suspend fun saveTopologyNode(command: DeviceTopologyNodeSaveInput): List<DeviceTreeNodeOutput> = transaction {
        val rulePlanId = resolveRulePlanId(command.rulePlanId)
        val topologyRelation = command.relation.toTopologyRelation()
        val name = command.name.optionalTrim()
        val parentDeviceId = command.pid.requiredParentDeviceId()
        val realParentDeviceId = parentDeviceId.takeIf { id -> id != ROOT_PARENT_DEVICE_ID }
        val childDeviceIds = command.parseDeviceIds()
        validateTopologyDevices(childDeviceIds, realParentDeviceId)

        if (name == null) {
            childDeviceIds.forEach { childDeviceId ->
                if (realParentDeviceId != null) {
                    validateTopologyParent(rulePlanId, childDeviceId, realParentDeviceId, topologyRelation)
                    upsertTopologyRelation(rulePlanId, realParentDeviceId, childDeviceId, topologyRelation)
                }
            }
            return@transaction buildTopologyTree(rulePlanId, topologyRelation)
        }

        validateTopologyNodeNameUnique(rulePlanId, name, null)
        val categoryType = command.requirePowerTopologyNodeType()
        val category = findOptionalDeviceCategory(command.categoryId)
        val newDeviceId = createTopologyDevice(rulePlanId, categoryType, category, name, command.limitCurrent)
        if (realParentDeviceId != null) {
            upsertTopologyRelation(rulePlanId, realParentDeviceId, newDeviceId, topologyRelation)
        }
        childDeviceIds.forEach { childDeviceId ->
            validateTopologyParent(rulePlanId, childDeviceId, newDeviceId, topologyRelation)
            upsertTopologyRelation(rulePlanId, newDeviceId, childDeviceId, topologyRelation)
        }
        buildTopologyTree(rulePlanId, topologyRelation)
    }

    override suspend fun editTopologyNode(command: DeviceTopologyNodeSaveInput): List<DeviceTreeNodeOutput> = transaction {
        val deviceId = command.deviceId ?: throw ValidationException("编辑节点的设备 ID 不能为空")
        val topologyDevice = requireSupplyTopologyDevice(deviceId)
        val rulePlanId = resolveTopologyNodeRulePlanId(command.rulePlanId, topologyDevice.rulePlanId)
        val topologyRelation = command.relation.toTopologyRelation()
        val name = command.name.optionalTrim() ?: throw ValidationException("节点名称不能为空")
        val parentDeviceId = command.pid.requiredParentDeviceId()
        val realParentDeviceId = parentDeviceId.takeIf { id -> id != ROOT_PARENT_DEVICE_ID }
        validateTopologyDevices(emptySet(), realParentDeviceId)
        validateTopologyParent(rulePlanId, deviceId, realParentDeviceId, topologyRelation)
        validateTopologyNodeNameUnique(rulePlanId, name, deviceId)
        val categoryType = command.requirePowerTopologyNodeType()
        val category = findOptionalDeviceCategory(command.categoryId)

        updateTopologyDevice(deviceId, categoryType, category, name, command.limitCurrent)
        if (realParentDeviceId == null) {
            deleteIncomingTopologyRelation(rulePlanId, deviceId, topologyRelation)
        } else {
            upsertTopologyRelation(rulePlanId, realParentDeviceId, deviceId, topologyRelation)
        }
        buildTopologyTree(rulePlanId, topologyRelation)
    }

    override suspend fun createFastTopology(command: FastTopologyInput): List<DeviceTreeNodeOutput> = transaction {
        val rulePlanId = command.rulePlanId.requiredRulePlanId()
        val rootDeviceId = findOrCreateTopologyDevice(
            rulePlanId,
            PowerTopologyCategoryType.SUBSTATION,
            FAST_TOPOLOGY_ROOT_NAME,
        )
        val branchDeviceId = findOrCreateTopologyDevice(
            rulePlanId,
            PowerTopologyCategoryType.LOW_VOLTAGE,
            FAST_TOPOLOGY_BRANCH_NAME,
        )
        val leafDeviceIds = FAST_TOPOLOGY_LEAF_NODES.map { (categoryType, name) ->
            findOrCreateTopologyDevice(rulePlanId, categoryType, name)
        }
        upsertTopologyRelation(rulePlanId, rootDeviceId, branchDeviceId, DEFAULT_TOPOLOGY_RELATION)
        leafDeviceIds.forEach { leafDeviceId ->
            upsertTopologyRelation(rulePlanId, branchDeviceId, leafDeviceId, DEFAULT_TOPOLOGY_RELATION)
        }
        buildTopologyTree(rulePlanId, DEFAULT_TOPOLOGY_RELATION)
    }

    override suspend fun deleteTopologyNode(
        rulePlanId: Long?,
        parentDeviceId: Long?,
        deviceId: Long,
        relation: String?,
    ): List<DeviceTreeNodeOutput> = transaction {
        val topologyRelation = relation.toTopologyRelation()
        val topologyDevice = requireSupplyTopologyDevice(deviceId)
        val resolvedRulePlanId = resolveTopologyNodeRulePlanId(rulePlanId, topologyDevice.rulePlanId)
        val topologyRelations = queryTopologyRelations(resolvedRulePlanId, topologyRelation)
        val relationIdsToDelete = topologyRelations.resolveTopologyRelationIdsToDelete(deviceId, parentDeviceId)
        val detachedDeviceIds = topologyRelations.resolveDetachedTopologyDeviceIds(
            deviceId = deviceId,
            parentDeviceId = parentDeviceId,
            relationIdsToDelete = relationIdsToDelete,
        )
        deleteTopologyRelations(relationIdsToDelete)
        deleteDetachedSupplyDevices(detachedDeviceIds)
        buildTopologyTree(resolvedRulePlanId, topologyRelation)
    }

    private fun queryDefaultTopology(): List<BaseNodeRelation> =
        sqlClient.createQuery(BaseNodeRelation::class) {
            where(table.graphId.isNull())
            orderBy(table.id.asc())
            select(table)
        }.limit(DEFAULT_TOPOLOGY_RELATION_LIMIT).execute()

    private fun queryTopologyTreeGraph(
        rulePlanId: Long,
        relation: String?,
    ): DeviceTopologyTreeGraph {
        val relations = sqlClient.createQuery(BaseNodeRelation::class) {
            where(table.graphId eq rulePlanId)
            relation?.let { value -> where(table.relation eq value) }
            orderBy(table.id.asc())
            select(table)
        }.limit(DEFAULT_TOPOLOGY_RELATION_LIMIT).execute()
        val devices = sqlClient.createQuery(IotDevice::class) {
            where(table.rulePlanId eq rulePlanId)
            orderBy(table.id.asc())
            select(table.fetch(TOPOLOGY_DEVICE_FETCHER))
        }.execute()
        return DeviceTopologyTreeGraph(devices, relations)
    }

    private fun buildTopologyTree(rulePlanId: Long, relation: String): List<DeviceTreeNodeOutput> =
        queryTopologyTreeGraph(rulePlanId, relation).toDeviceTreeNodes(null, null)

    private fun resolveRulePlanId(requestedRulePlanId: Long?): Long {
        if (rulePlanResolvers.size > 1) {
            throw ValidationException("只能配置一个供电拓扑规则方案解析器")
        }
        val value = requestedRulePlanId
            ?: rulePlanResolvers.singleOrNull()?.enabledRulePlanId()
            ?: throw ValidationException("规则方案 ID 不能为空，且未配置启用的规则方案")
        if (value <= 0) {
            throw ValidationException("规则方案 ID 格式不正确：$value")
        }
        return value
    }

    private fun createTopologyDevice(
        rulePlanId: Long,
        categoryType: PowerTopologyCategoryType,
        category: IotDeviceCategory?,
        name: String,
        limitCurrent: Double?,
    ): Long {
        val result = sqlClient.save(
            IotDevice {
                this.rulePlanId = rulePlanId
                this.name = name
                nodeType = categoryType.code
                topologyLimitCurrent = limitCurrent
                category?.let { value -> categories = listOf(IotDeviceCategory { id = value.id }) }
            },
            SaveMode.INSERT_ONLY,
        )
        return result.modifiedEntity.id
    }

    private fun updateTopologyDevice(
        deviceId: Long,
        categoryType: PowerTopologyCategoryType,
        category: IotDeviceCategory?,
        name: String,
        limitCurrent: Double?,
    ) {
        sqlClient.save(
            IotDevice {
                id = deviceId
                this.name = name
                nodeType = categoryType.code
                topologyLimitCurrent = limitCurrent
                category?.let { value -> categories = listOf(IotDeviceCategory { id = value.id }) }
            },
        ) {
            setMode(SaveMode.UPDATE_ONLY)
            if (category != null) {
                setAssociatedModeAll(AssociatedSaveMode.REPLACE)
            }
        }
    }

    private fun findOrCreateTopologyDevice(
        rulePlanId: Long,
        categoryType: PowerTopologyCategoryType,
        name: String,
    ): Long {
        val existingDeviceId = sqlClient.createQuery(IotDevice::class) {
            where(table.rulePlanId eq rulePlanId)
            where(table.name eq name)
            where(table.nodeType eq categoryType.code)
            select(table.id)
        }.limit(1).execute().firstOrNull()
        if (existingDeviceId != null) {
            return existingDeviceId
        }
        return createTopologyDevice(rulePlanId, categoryType, null, name, null)
    }

    private fun findOptionalDeviceCategory(categoryId: Long?): IotDeviceCategory? {
        categoryId ?: return null
        return sqlClient.createQuery(IotDeviceCategory::class) {
            where(table.id eq categoryId)
            select(table)
        }.limit(1).execute().firstOrNull()
            ?: throw ValidationException("设备分类不存在：$categoryId")
    }

    private fun upsertTopologyRelation(
        rulePlanId: Long,
        parentDeviceId: Long,
        deviceId: Long,
        relation: String,
    ) {
        // 网状拓扑允许多父：只保证这条边存在，不删除该节点其它上级连接。
        val exists = sqlClient.createQuery(BaseNodeRelation::class) {
            where(table.graphId eq rulePlanId)
            where(table.fromNodeId eq parentDeviceId)
            where(table.toNodeId eq deviceId)
            where(table.relation eq relation)
            select(table.id)
        }.limit(1).execute().isNotEmpty()
        if (!exists) {
            sqlClient.save(
                BaseNodeRelation {
                    graphId = rulePlanId
                    fromNodeId = parentDeviceId
                    toNodeId = deviceId
                    this.relation = relation
                },
                SaveMode.INSERT_ONLY,
            )
        }
    }

    private fun deleteIncomingTopologyRelation(rulePlanId: Long, deviceId: Long, relation: String) {
        sqlClient.createDelete(BaseNodeRelation::class) {
            where(table.graphId eq rulePlanId)
            where(table.toNodeId eq deviceId)
            where(table.relation eq relation)
        }.execute()
    }

    private fun validateTopologyDevices(
        deviceIds: Set<Long>,
        parentDeviceId: Long?,
    ) {
        val allIds = (deviceIds + listOfNotNull(parentDeviceId)).toSet()
        if (allIds.isEmpty()) {
            return
        }
        val existingDeviceIds = sqlClient.createQuery(IotDevice::class) {
            where(table.id valueIn allIds)
            select(table.id)
        }.execute().toSet()
        val missingDeviceIds = allIds - existingDeviceIds
        if (missingDeviceIds.isNotEmpty()) {
            throw ValidationException("设备不存在：${missingDeviceIds.joinToString()}")
        }
        if (parentDeviceId != null && parentDeviceId in deviceIds) {
            throw ValidationException("设备不能选择自己作为上级设备")
        }
    }

    private fun validateTopologyParent(
        rulePlanId: Long,
        deviceId: Long,
        parentDeviceId: Long?,
        relation: String,
    ) {
        if (parentDeviceId == null) {
            return
        }
        if (parentDeviceId == deviceId) {
            throw ValidationException("设备不能选择自己作为上级设备")
        }
        // 网状拓扑允许成环，这里不做环检测；仅按可配置 predicate 校验上级类型是否允许。
        val child = requireSupplyTopologyDevice(deviceId).powerTopologyCategoryTypeOrNull()?.code
        val parent = requireSupplyTopologyDevice(parentDeviceId).powerTopologyCategoryTypeOrNull()?.code
        if (!hierarchyConfig.load().allowsParent(child, parent)) {
            throw ValidationException("不允许的上级类型：${child ?: "未知"} 的上级不能是 ${parent ?: "未知"}")
        }
    }

    private fun validateTopologyNodeNameUnique(
        rulePlanId: Long,
        name: String,
        excludedDeviceId: Long?,
    ) {
        val existing = sqlClient.createQuery(IotDevice::class) {
            where(table.rulePlanId eq rulePlanId)
            where(table.name eq name)
            excludedDeviceId?.let { id -> where(table.id ne id) }
            select(table.fetch(TOPOLOGY_DEVICE_FETCHER))
        }.limit(1).execute().firstOrNull() ?: return
        val categoryTypeDesc = existing.powerTopologyCategoryTypeOrNull()?.desc ?: "未知分类"
        throw ValidationException("供电拓扑节点名称已存在:$name，分类为:$categoryTypeDesc")
    }

    private fun requireSupplyTopologyDevice(deviceId: Long): IotDevice {
        val device = sqlClient.createQuery(IotDevice::class) {
            where(table.id eq deviceId)
            select(table.fetch(TOPOLOGY_DEVICE_FETCHER))
        }.limit(1).execute().firstOrNull()
            ?: throw ValidationException("供电拓扑节点不存在：$deviceId")
        if (device.powerTopologyCategoryTypeOrNull() == null) {
            throw ValidationException("终端设备不可删除供电拓扑关系")
        }
        return device
    }

    private fun queryTopologyRelations(
        rulePlanId: Long,
        relation: String,
    ): List<BaseNodeRelation> = sqlClient.createQuery(BaseNodeRelation::class) {
        where(table.graphId eq rulePlanId)
        where(table.relation eq relation)
        orderBy(table.id.asc())
        select(table)
    }.execute()

    private fun deleteTopologyRelations(relationIds: Collection<Long>) {
        relationIds.distinct().forEach { relationId -> sqlClient.deleteById(BaseNodeRelation::class, relationId) }
    }

    private fun deleteDetachedSupplyDevices(deviceIds: Collection<Long>) {
        val ids = deviceIds.distinct()
        if (ids.isEmpty()) {
            return
        }
        val supplyDeviceIds = sqlClient.createQuery(IotDevice::class) {
            where(table.id valueIn ids)
            where(table.nodeType valueIn POWER_TOPOLOGY_CATEGORY_CODES)
            select(table.id)
        }.execute()
        supplyDeviceIds.forEach { deviceId -> sqlClient.deleteById(IotDevice::class, deviceId) }
    }

    private fun queryRootDevices(
        deviceId: Long?,
        keyword: String?,
    ): List<IotDevice> = sqlClient.createQuery(IotDevice::class) {
        deviceId?.let { id -> where(table.id eq id) }
        keyword?.let { value ->
            val pattern = "%$value%"
            where(
                or(
                    table.name ilike pattern,
                    table.deviceKey ilike pattern,
                    table.serialNumber ilike pattern,
                ),
            )
        }
        orderBy(table.id.asc())
        select(table.fetch(TOPOLOGY_DEVICE_FETCHER))
    }.limit(DEFAULT_TOPOLOGY_ROOT_LIMIT).execute()

    private fun queryDescendantTopology(
        roots: List<IotDevice>,
        depth: Int,
    ): IotDeviceTopologyGraphOutput {
        val devices = linkedMapOf<Long, IotDevice>()
        val relations = linkedMapOf<Long, BaseNodeRelation>()
        roots.forEach { device -> devices[device.id] = device }
        val visitedDeviceIds = roots.mapTo(hashSetOf(), IotDevice::id)
        var frontier = visitedDeviceIds.toSet()
        var remainingDepth = depth
        while (frontier.isNotEmpty() && remainingDepth > 0) {
            val outgoingRelations = queryOutgoingRelations(frontier)
            val targetDevices = queryDevicesByIds(outgoingRelations.map(BaseNodeRelation::toNodeId))
            outgoingRelations.forEach { relation -> relations[relation.id] = relation }
            targetDevices.forEach { device -> devices[device.id] = device }
            val nextFrontier = targetDevices.mapNotNullTo(linkedSetOf()) { device ->
                device.id.takeIf(visitedDeviceIds::add)
            }
            frontier = nextFrontier
            remainingDepth -= 1
        }
        return devices.values.toList().toTopologyResponse(relations.values.toList())
    }

    private fun queryDevicesByIds(deviceIds: Collection<Long>): List<IotDevice> {
        if (deviceIds.isEmpty()) {
            return emptyList()
        }
        return sqlClient.createQuery(IotDevice::class) {
            where(table.id valueIn deviceIds)
            orderBy(table.id.asc())
            select(table.fetch(TOPOLOGY_DEVICE_FETCHER))
        }.execute()
    }

    private fun queryOutgoingRelations(fromDeviceIds: Collection<Long>): List<BaseNodeRelation> =
        sqlClient.createQuery(BaseNodeRelation::class) {
            where(table.fromNodeId valueIn fromDeviceIds)
            orderBy(table.id.asc())
            select(table)
        }.execute()
}

private fun String?.toPowerTopologyCategoryType(): PowerTopologyCategoryType? {
    val code = optionalTrim() ?: return null
    return PowerTopologyCategoryType.fromCode(code)
        ?: throw ValidationException("节点类型不属于供电拓扑：$code")
}

private fun DeviceTopologyNodeSaveInput.requirePowerTopologyNodeType(): PowerTopologyCategoryType =
    nodeType.toPowerTopologyCategoryType()
        ?: throw ValidationException("节点类型不能为空")

internal fun List<IotDevice>.toTopologyResponse(
    relations: List<BaseNodeRelation>,
): IotDeviceTopologyGraphOutput {
    val deviceById = associateBy(IotDevice::id)
    val parentDevicesById = mutableMapOf<Long, MutableList<IotDevice>>()
    val childrenDevicesById = mutableMapOf<Long, MutableList<IotDevice>>()
    val validRelations = relations.mapNotNull { relation ->
        val fromDevice = deviceById[relation.fromNodeId] ?: return@mapNotNull null
        val toDevice = deviceById[relation.toNodeId] ?: return@mapNotNull null
        parentDevicesById.getOrPut(toDevice.id, ::mutableListOf).add(fromDevice)
        childrenDevicesById.getOrPut(fromDevice.id, ::mutableListOf).add(toDevice)
        relation
    }
    return IotDeviceTopologyGraphOutput(
        nodes = map { device ->
            IotDeviceTopologyNodeOutput(
                device = device,
                parentDevices = parentDevicesById[device.id].orEmpty(),
                childrenDevices = childrenDevicesById[device.id].orEmpty(),
            )
        },
        relations = validRelations,
    )
}

private val TOPOLOGY_DEVICE_FETCHER: Fetcher<IotDevice> = newFetcher(IotDevice::class).by {
    allScalarFields()
    categories { allScalarFields() }
}
private const val DEFAULT_TOPOLOGY_DEPTH = 4
private const val DEFAULT_TOPOLOGY_ROOT_LIMIT = 50
private const val DEFAULT_TOPOLOGY_RELATION_LIMIT = 500
private const val FAST_TOPOLOGY_ROOT_NAME = "变电站1"
private const val FAST_TOPOLOGY_BRANCH_NAME = "低压受总1"
private val FAST_TOPOLOGY_LEAF_NODES = listOf(
    PowerTopologyCategoryType.SWITCH to "刀闸1",
    PowerTopologyCategoryType.CABLE to "电缆1",
    PowerTopologyCategoryType.CABINET to "变电柜1",
)
