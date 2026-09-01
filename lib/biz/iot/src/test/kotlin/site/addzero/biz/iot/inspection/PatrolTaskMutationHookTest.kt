package site.addzero.biz.iot.inspection
import site.addzero.iot.driver.*

import site.addzero.biz.iot.inspection.task.service.impl.withSaveDefaults
import org.babyfish.jimmer.ImmutableObjects
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.inspection.task.generated.entity.IotPatrolTask
import site.addzero.biz.iot.inspection.task.generated.entity.by
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus

class PatrolTaskMutationHookTest {
    @Test
    fun `supplies task number and initial status before create`() {
        val task = IotPatrolTask {}

        val prepared = task.withSaveDefaults(defaultStatus = true) { "XJRW-20260821-0001" }

        assertEquals("XJRW-20260821-0001", prepared.orderNo)
        assertEquals(IotWorkOrderStatus.PENDING, prepared.workOrderStatus)
    }

    @Test
    fun `keeps canonical values while updating existing task`() {
        val task = IotPatrolTask {
            orderNo = "XJRW-EXISTING"
            workOrderStatus = IotWorkOrderStatus.PROCESSING
        }

        val prepared = task.withSaveDefaults(defaultStatus = false)

        assertEquals("XJRW-EXISTING", prepared.orderNo)
        assertEquals(IotWorkOrderStatus.PROCESSING, prepared.workOrderStatus)
    }

    @Test
    fun `keeps explicit canonical task values`() {
        var generated = false
        val task = IotPatrolTask {
            orderNo = "XJRW-CUSTOM"
            workOrderStatus = IotWorkOrderStatus.COMPLETED
        }

        val prepared = task.withSaveDefaults(defaultStatus = true) {
            generated = true
            "XJRW-GENERATED"
        }

        assertFalse(generated)
        assertEquals("XJRW-CUSTOM", prepared.orderNo)
        assertEquals(IotWorkOrderStatus.COMPLETED, prepared.workOrderStatus)
    }

    @Test
    fun `keeps omitted canonical values unloaded before update`() {
        val prepared = IotPatrolTask {}.withSaveDefaults(defaultStatus = false)

        assertFalse(ImmutableObjects.isLoaded(prepared, "orderNo"))
        assertFalse(ImmutableObjects.isLoaded(prepared, "workOrderStatus"))
    }
}
