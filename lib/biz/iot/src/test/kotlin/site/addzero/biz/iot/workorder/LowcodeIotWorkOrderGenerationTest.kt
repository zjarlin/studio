package site.addzero.biz.iot.workorder
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeModelContract

import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.InheritanceType
import org.babyfish.jimmer.sql.JoinedTableDissociateAction
import site.addzero.biz.iot.inspection.task.generated.entity.IotPatrolTask
import site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask
import site.addzero.biz.iot.repair.generated.entity.IotMalfunction
import site.addzero.biz.iot.repair.task.generated.entity.IotRepairTask
import site.addzero.biz.iot.workorder.generated.entity.IotWorkOrder
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class LowcodeIotWorkOrderGenerationTest {
    @Test
    fun `generates joined inheritance metadata for all work order types`() {
        val rootType = ImmutableType.get(IotWorkOrder::class.java)
        val inheritance = assertNotNull(rootType.inheritanceInfo)

        assertEquals(InheritanceType.JOINED, inheritance.strategy)
        assertEquals(JoinedTableDissociateAction.LAX, inheritance.joinedTableDissociateAction)
        assertEquals("workOrderType", inheritance.discriminatorProp.name)
        assertFalse(rootType.isInstantiable)
        assertTrue(IotWorkOrder::class.java.isAssignableFrom(IotMaintenanceTask::class.java))
        assertTrue(IotWorkOrder::class.java.isAssignableFrom(IotRepairTask::class.java))
        assertTrue(IotWorkOrder::class.java.isAssignableFrom(IotPatrolTask::class.java))
        assertTrue(IotWorkOrder::class.java.isAssignableFrom(IotMalfunction::class.java))
    }

    @Test
    fun `generates one read oriented work order route`() {
        val contract = runtimeModelContract("iotWorkOrder")
        val properties = contract.properties.associateBy { property -> property.name }

        assertEquals("/iot/work-order", contract.path)
        assertFalse("CREATE" in contract.enabledOperations)
        assertFalse("UPDATE" in contract.enabledOperations)
        assertFalse("UPSERT" in contract.enabledOperations)
        assertFalse("DELETE" in contract.enabledOperations)
        assertFalse("DELETE_LIST" in contract.enabledOperations)
        assertTrue("PAGE" in contract.enabledOperations)
        assertTrue("workOrderType" in properties)
        assertTrue("tenantId" in properties)
        assertTrue("orderNo" in properties)
        assertTrue("title" in properties)
        assertTrue("workOrderStatus" in properties)
        assertTrue("device" in properties)
        assertEquals("string", properties.getValue("workOrderType").type)
        assertEquals(
            setOf("MAINTENANCE", "REPAIR", "PATROL", "MALFUNCTION"),
            properties.getValue("workOrderType").enumValues.toSet(),
        )
        assertEquals("workOrderType", contract.discriminator?.propertyName)
        assertEquals(
            setOf("MAINTENANCE", "REPAIR", "PATROL", "MALFUNCTION"),
            contract.discriminator?.mapping?.keys,
        )
        assertEquals(4, contract.dtoSchemas.size)
        assertEquals(
            setOf("keyword", "status", "deviceId", "workOrderType", "tenantId", "createTime"),
            contract.queryFields.mapTo(linkedSetOf()) { field -> field.parameterName },
        )
        assertEquals(
            listOf("device.*", "deviceId"),
            contract.fetchPaths,
        )
    }
}
