package site.addzero.biz.iot.driver.binding.runtime
import site.addzero.iot.driver.*

import org.koin.core.annotation.Single
import tools.jackson.databind.JsonNode

data class IotBindingScope(
    val targetNodeId: Long,
    val sourceNodeIds: List<Long>,
) {
    init {
        require(sourceNodeIds.isNotEmpty()) { "接入配置继承范围不能为空" }
        require(sourceNodeIds.distinct().size == sourceNodeIds.size) { "接入配置继承范围存在重复节点" }
    }
}

data class IotConnectionBindingRecord(
    val id: Long,
    val ownerNodeId: Long,
    val revision: String,
    val capabilityKey: String?,
    val capabilityVersion: String?,
    val configuration: JsonNode,
)

data class IotThingBindingRecord(
    val id: Long,
    val ownerNodeId: Long,
    val thingModelId: Long,
    val connectionBindingId: Long?,
    val capabilityKey: String?,
    val capabilityVersion: String?,
    val configuration: JsonNode,
)

data class IotNodeRuntimePlan(
    val targetNodeId: Long,
    val connections: Map<Long, IotConnectionBindingRecord>,
    val thingBindings: List<IotThingBindingRecord>,
)

@Single
class IotBindingRuntimePlanResolver(
    private val store: IotBindingStore,
) {
    fun resolve(scopes: Collection<IotBindingScope>): Map<Long, IotNodeRuntimePlan> {
        if (scopes.isEmpty()) {
            return emptyMap()
        }
        val sourceNodeIds = scopes.flatMap(IotBindingScope::sourceNodeIds).toSet()
        val connectionsByOwner = store.findConnections(sourceNodeIds)
            .groupBy(IotConnectionBindingRecord::ownerNodeId)
        val thingsByOwner = store.findThingBindings(sourceNodeIds)
            .groupBy(IotThingBindingRecord::ownerNodeId)
        return scopes.associate { scope ->
            scope.targetNodeId to resolveScope(scope, connectionsByOwner, thingsByOwner)
        }
    }

    private fun resolveScope(
        scope: IotBindingScope,
        connectionsByOwner: Map<Long, List<IotConnectionBindingRecord>>,
        thingsByOwner: Map<Long, List<IotThingBindingRecord>>,
    ): IotNodeRuntimePlan {
        val connections = scope.sourceNodeIds
            .flatMap { ownerNodeId -> connectionsByOwner[ownerNodeId].orEmpty() }
            .associateBy(IotConnectionBindingRecord::id)
        val effectiveThings = linkedMapOf<ThingRouteKey, IotThingBindingRecord>()
        scope.sourceNodeIds.forEach { ownerNodeId ->
            thingsByOwner[ownerNodeId].orEmpty()
                .sortedBy(IotThingBindingRecord::id)
                .forEach { binding -> effectiveThings[binding.routeKey()] = binding }
        }
        effectiveThings.values.forEach { binding ->
            val connectionId = binding.connectionBindingId ?: return@forEach
            require(connectionId in connections) {
                "物模型绑定 ${binding.id} 引用了继承范围外的连接配置 $connectionId"
            }
        }
        return IotNodeRuntimePlan(
            targetNodeId = scope.targetNodeId,
            connections = connections,
            thingBindings = effectiveThings.values.toList(),
        )
    }
}

private data class ThingRouteKey(
    val thingModelId: Long,
    val connectionBindingId: Long?,
    val capabilityKey: String?,
)

private fun IotThingBindingRecord.routeKey() = ThingRouteKey(
    thingModelId = thingModelId,
    connectionBindingId = connectionBindingId,
    capabilityKey = capabilityKey,
)
