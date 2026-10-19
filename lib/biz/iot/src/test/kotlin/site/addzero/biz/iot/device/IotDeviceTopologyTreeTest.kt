package site.addzero.biz.iot.device
import site.addzero.iot.driver.*

import site.addzero.biz.iot.device.generated.dto.DeviceTopologyTreeGraph
import site.addzero.biz.iot.device.generated.dto.DeviceTreeNodeOutput


import site.addzero.biz.iot.device.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.persistence.model.BaseNodeRelation

class IotDeviceTopologyTreeTest {
    @Test
    fun `creates path-specific nodes for a device with multiple parents`() {
        val rootA = device(1, "A 变电站", "substation")
        val rootB = device(2, "B 变电站", "substation")
        val shared = device(3, "共用低压受总", "low_voltage")
        val leaf = device(4, "一号电缆", "cable")
        val graph = DeviceTopologyTreeGraph(
            devices = listOf(rootA, rootB, shared, leaf),
            relations = listOf(
                relation(11, rootA, shared),
                relation(12, rootB, shared),
                relation(13, shared, leaf),
            ),
        )

        val tree = graph.toDeviceTreeNodes(null, null)
        val sharedNodes = tree.flatNodes().filter { node -> node.deviceId == 3L }
        val leafNodes = tree.flatNodes().filter { node -> node.deviceId == 4L }

        assertEquals(setOf("device:1/3", "device:2/3"), sharedNodes.mapTo(hashSetOf(), DeviceTreeNodeOutput::id))
        assertEquals(setOf("device:1/3/4", "device:2/3/4"), leafNodes.mapTo(hashSetOf(), DeviceTreeNodeOutput::id))
        assertEquals(listOf("A 变电站", "共用低压受总", "一号电缆"), leafNodes.first().breadcrumbs)
        assertTrue(leafNodes.all(DeviceTreeNodeOutput::canAddRuleFlag))
    }

    @Test
    fun `keeps ancestors and descendants when filtering the normal tree`() {
        val root = device(1, "总变电站", "substation")
        val branch = device(2, "低压受总", "low_voltage")
        val leaf = device(3, "目标电缆", "cable")
        val graph = DeviceTopologyTreeGraph(
            devices = listOf(root, branch, leaf),
            relations = listOf(relation(11, root, branch), relation(12, branch, leaf)),
        )

        val tree = graph.toDeviceTreeNodes(PowerTopologyCategoryType.CABLE, "目标")

        assertEquals(listOf(1L, 2L, 3L), tree.flatNodes().map(DeviceTreeNodeOutput::deviceId))
    }

    @Test
    fun `select parent mode uses configurable parent predicate`() {
        val root = device(1, "总变电站", "substation")
        val branch = device(2, "低压受总", "low_voltage")
        val leaf = device(3, "一号电缆", "cable")
        val graph = DeviceTopologyTreeGraph(
            devices = listOf(root, branch, leaf),
            relations = listOf(relation(11, root, branch), relation(12, branch, leaf)),
        )

        val tree = graph.toSelectableParentTreeNodes(PowerTopologyCategoryType.CABLE, null)
        val nodes = tree.flatNodes()

        // 默认规则允许刀闸/电缆/配电柜同级互连，因此同级电缆也可作为可选上级。
        assertEquals(listOf(1L, 2L, 3L), nodes.map(DeviceTreeNodeOutput::deviceId))
        assertFalse(nodes.first().selectable)
        assertTrue(nodes[1].selectable)
        assertTrue(nodes.last().selectable)
    }

    @Test
    fun `select parent mode honors a restricted predicate`() {
        val root = device(1, "总变电站", "substation")
        val branch = device(2, "低压受总", "low_voltage")
        val leaf = device(3, "一号电缆", "cable")
        val graph = DeviceTopologyTreeGraph(
            devices = listOf(root, branch, leaf),
            relations = listOf(relation(11, root, branch), relation(12, branch, leaf)),
        )
        val restricted = TopologyHierarchyConfig(
            linkedMapOf(
                PowerTopologyCategoryType.SUBSTATION.code to emptyList(),
                PowerTopologyCategoryType.LOW_VOLTAGE.code to listOf(PowerTopologyCategoryType.SUBSTATION.code),
                PowerTopologyCategoryType.CABLE.code to listOf(PowerTopologyCategoryType.LOW_VOLTAGE.code),
            ),
        )

        val nodes = graph.toSelectableParentTreeNodes(PowerTopologyCategoryType.CABLE, null, restricted).flatNodes()

        assertEquals(listOf(1L, 2L), nodes.map(DeviceTreeNodeOutput::deviceId))
        assertTrue(nodes.last().selectable)
    }

    private fun device(id: Long, name: String, categoryType: String): IotDevice = IotDevice {
        this.id = id
        this.name = name
        nodeType = categoryType
    }

    private fun relation(id: Long, parent: IotDevice, child: IotDevice): BaseNodeRelation = BaseNodeRelation {
        this.id = id
        fromNodeId = parent.id
        toNodeId = child.id
    }

    private fun List<DeviceTreeNodeOutput>.flatNodes(): List<DeviceTreeNodeOutput> =
        flatMap { node -> listOf(node) + node.children.flatNodes() }
}
