package site.addzero.biz.iot.maintenance
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeModelContract

import tools.jackson.module.kotlin.jacksonObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus

class LowcodeIotMaintenanceGenerationTest {
    @Test
    fun `generates maintenance metadata from KDoc and reserves custom operations`() {
        val plan = runtimeModelContract("iotMaintenancePlan")
        val task = runtimeModelContract("iotMaintenanceTask")

        assertEquals(
            "IoT 保养计划。\n\n保养计划是设备保养业务的规则模板，用于维护周期、负责人、项目清单和保养要求。",
            plan.modelDescription,
        )
        assertEquals("保养周期，单位为天。", plan.properties.single { it.name == "periodDays" }.description)
        assertFalse(task.properties.any { it.name == "taskStatus" })
        assertTrue(task.properties.any { it.name == "workOrderStatus" })
        assertFalse("CREATE" in plan.enabledOperations)
        assertFalse("DELETE" in plan.enabledOperations)
        assertFalse("DELETE_LIST" in plan.enabledOperations)
        assertTrue("PAGE" in plan.enabledOperations)
        assertFalse("CREATE" in task.enabledOperations)
        assertFalse("UPSERT" in task.enabledOperations)
        assertFalse("PAGE" in task.enabledOperations)
        assertTrue("GET" in task.enabledOperations)
        val taskExcel = checkNotNull(task.excel)
        assertEquals("MaintenanceTaskDO.xls", taskExcel.fileName)
        assertEquals("MaintenanceTaskDO导入模板.xls", taskExcel.templateFileName)
        assertEquals("version", taskExcel.importColumns.first().name)
        assertFalse(taskExcel.exportColumns.any { column -> column.name == "version" })
        assertEquals(
            taskExcel.importColumns.drop(1).map { column -> column.name },
            taskExcel.exportColumns.map { column -> column.name },
        )
    }

    @Test
    fun `serializes work order status with REST code`() {
        val mapper = jacksonObjectMapper()

        assertEquals("\"0\"", mapper.writeValueAsString(IotWorkOrderStatus.PENDING))
        assertEquals(IotWorkOrderStatus.OVERDUE, mapper.readValue("\"3\"", IotWorkOrderStatus::class.java))
    }
}
