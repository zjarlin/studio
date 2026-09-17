package site.addzero.iot.simulation.nodes

import org.eclipse.milo.opcua.sdk.core.Reference
import org.eclipse.milo.opcua.sdk.server.*
import org.eclipse.milo.opcua.sdk.server.items.*
import org.eclipse.milo.opcua.sdk.server.methods.AbstractMethodInvocationHandler
import org.eclipse.milo.opcua.sdk.server.nodes.*
import org.eclipse.milo.opcua.sdk.server.util.SubscriptionModel
import org.eclipse.milo.opcua.stack.core.OpcUaDataType
import org.eclipse.milo.opcua.stack.core.NodeIds
import org.eclipse.milo.opcua.stack.core.types.builtin.*
import org.eclipse.milo.opcua.stack.core.types.builtin.unsigned.Unsigned.ubyte
import org.eclipse.milo.opcua.stack.core.types.structured.Argument
import site.addzero.iot.simulation.*

internal class NodeSpace(server: OpcUaServer, index: Int) : ManagedNamespaceWithLifecycle(server, "urn:device-simulator:$index") {
    private val subscription = SubscriptionModel(server, this)
    init { require(namespaceIndex.toInt() == index); lifecycleManager.addLifecycle(subscription) }
    fun addPoint(point: SimulationPoint, type: NodeValue): UaVariableNode {
        val id = NodeId.parse(point.address)
        val node = UaVariableNode.build(nodeContext) { builder -> builder.setNodeId(id)
            .setBrowseName(QualifiedName(id.namespaceIndex, point.identifier))
            .setDisplayName(LocalizedText(point.name)).setDescription(LocalizedText(point.description))
            .setDataType(type.typeId).setTypeDefinition(NodeIds.BaseDataVariableType)
            .setAccessLevel(ubyte(if (point.writable) 3 else 1)).setUserAccessLevel(ubyte(if (point.writable) 3 else 1))
            .setValueRank(if (point.value is List<*>) 1 else -1)
            .setValue(DataValue(Variant(type.convert(point.value)))).build() }
        nodeManager.addNode(node)
        node.addReference(Reference(id, NodeIds.Organizes, NodeIds.ObjectsFolder.expanded(), false))
        return node
    }
    fun objectNode(address: String): UaObjectNode {
        val id = NodeId.parse(address)
        val existing = server.addressSpaceManager.getManagedNode(id).orElse(null)
        if (existing != null) return existing as UaObjectNode
        val node = UaObjectNode.build(nodeContext) { builder -> builder.setNodeId(id).setBrowseName(QualifiedName(id.namespaceIndex, id.identifier.toString())).setDisplayName(LocalizedText(id.identifier.toString())).build() }
        nodeManager.addNode(node)
        node.addReference(Reference(id, NodeIds.Organizes, NodeIds.ObjectsFolder.expanded(), false))
        return node
    }
    fun addAction(action: SimulationAction, update: (Map<String, Any>) -> Unit) {
        val id = NodeId.parse(action.methodAddress)
        val node = UaMethodNode.builder(nodeContext).setNodeId(id)
            .setBrowseName(QualifiedName(id.namespaceIndex, action.identifier)).setDisplayName(LocalizedText(action.identifier)).build()
        fun argument(index: Int, type: String) = Argument("arg$index", OpcUaDataType.valueOf(type).nodeId, -1, null, LocalizedText("arg$index"))
        val inputs = action.inputTypes.mapIndexed { i, type -> argument(i, type) }.toTypedArray()
        val outputs = action.outputValues.mapIndexed { i, value -> argument(i, inferType(value)) }.toTypedArray()
        val results = action.outputValues.mapIndexed { i, value -> Variant(NodeValue(SimulationPoint("output$i", "unused", value)).convert(value)) }.toTypedArray()
        node.inputArguments = inputs; node.outputArguments = outputs
        node.invocationHandler = object : AbstractMethodInvocationHandler(node) {
            override fun getInputArguments() = inputs
            override fun getOutputArguments() = outputs
            override fun invoke(context: InvocationContext, values: Array<Variant>): Array<Variant> {
                if (action.updates.isNotEmpty()) update(action.updates)
                return results
            }
        }
        nodeManager.addNode(node)
        node.addReference(Reference(id, NodeIds.HasComponent, NodeId.parse(action.objectAddress).expanded(), false))
    }
    override fun onDataItemsCreated(items: List<DataItem>) = subscription.onDataItemsCreated(items)
    override fun onDataItemsModified(items: List<DataItem>) = subscription.onDataItemsModified(items)
    override fun onDataItemsDeleted(items: List<DataItem>) = subscription.onDataItemsDeleted(items)
    override fun onMonitoringModeChanged(items: List<MonitoredItem>) = subscription.onMonitoringModeChanged(items)
}
