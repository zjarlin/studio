package site.addzero.biz.iot.device
import site.addzero.iot.driver.*

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.model.BaseNodeRelation

class IotDeviceTopologyMutationTest {
    @Test
    fun `accepts empty root parent and validates rule plan ownership`() {
        assertEquals(ROOT_PARENT_DEVICE_ID, null.requiredParentDeviceId())
        assertEquals(ROOT_PARENT_DEVICE_ID, " ".requiredParentDeviceId())
        assertEquals(200L, resolveTopologyNodeRulePlanId(null, 200L))
        assertThrows<ValidationException> { resolveTopologyNodeRulePlanId(100L, 200L) }
    }

    @Test
    fun `deletes single-parent relation and orphan supply subtree`() {
        val relations = listOf(
            relation(101, 1, 2),
            relation(102, 2, 3),
        )

        val relationIds = relations.resolveTopologyRelationIdsToDelete(deviceId = 2, parentDeviceId = 1)
        val deviceIds = relations.resolveDetachedTopologyDeviceIds(2, 1, relationIds)

        assertEquals(setOf(101L, 102L), relationIds)
        assertEquals(setOf(2L, 3L), deviceIds)
    }

    @Test
    fun `keeps shared supply subtree when deleting one parent path`() {
        val relations = listOf(
            relation(101, 1, 3),
            relation(102, 2, 3),
            relation(103, 3, 4),
        )

        val relationIds = relations.resolveTopologyRelationIdsToDelete(deviceId = 3, parentDeviceId = 1)
        val deviceIds = relations.resolveDetachedTopologyDeviceIds(3, 1, relationIds)

        assertEquals(setOf(101L), relationIds)
        assertEquals(emptySet<Long>(), deviceIds)
    }

    @Test
    fun `keeps shared node while removing selected subtree`() {
        val relations = listOf(
            relation(101, 1, 2),
            relation(102, 2, 4),
            relation(103, 3, 4),
        )

        val relationIds = relations.resolveTopologyRelationIdsToDelete(deviceId = 2, parentDeviceId = 1)

        assertEquals(setOf(101L, 102L), relationIds)
    }

    @Test
    fun `rejects deleting a node from a parent path that does not exist`() {
        val relations = listOf(relation(101, 1, 2))

        assertThrows<ValidationException> {
            relations.resolveTopologyRelationIdsToDelete(deviceId = 2, parentDeviceId = 3)
        }
    }

    private fun relation(id: Long, fromDeviceId: Long, toDeviceId: Long): BaseNodeRelation =
        BaseNodeRelation {
            this.id = id
            fromNodeId = fromDeviceId
            toNodeId = toDeviceId
            relation = DEFAULT_TOPOLOGY_RELATION
        }
}
