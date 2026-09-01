package site.addzero.biz.iot.repair
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeModelContract

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LowcodeIotRepairGenerationTest {
    @Test
    fun `generates repair metadata from KDoc and reserves enriched routes`() {
        val malfunction = runtimeModelContract("iotMalfunction")
        val task = runtimeModelContract("iotRepairTask")
        val taskRecord = runtimeModelContract("iotRepairTaskRecord")

        assertEquals("IoT 故障上报。\n\n设备发生故障后由用户上报，并自动创建一条维修任务。", malfunction.modelDescription)
        assertEquals("IoT 维修任务详情", taskRecord.modelName)
        assertEquals("IoT 维修任务详情", taskRecord.modelDescription)
        assertFalse(malfunction.properties.any { it.name == "taskStatus" })
        assertTrue(malfunction.properties.any { it.name == "workOrderStatus" })
        assertEquals("最新一条维修处理记录。", task.properties.single { it.name == "latestRepairRecord" }.description)
        val taskExcel = checkNotNull(task.excel)
        assertTrue(taskExcel.importEnabled)
        assertTrue(taskExcel.exportEnabled)
        assertTrue(taskExcel.customExport)
        assertEquals(listOf("remark", "version", "workOrderStatus"), taskExcel.importColumns.map { column -> column.name })
        assertEquals(
            listOf(
                "orderNo",
                "deviceName",
                "deviceKey",
                "faultLocation",
                "urgentStatus",
                "workOrderStatus",
                "reporterWorkNo",
                "reporterMobile",
                "createTime",
            ),
            taskExcel.exportColumns.map { column -> column.name },
        )
        assertEquals("RepairTaskDO.xls", taskExcel.fileName)
        assertEquals("RepairTaskDO导入模板.xls", taskExcel.templateFileName)
        listOf(malfunction, task).forEach { contract ->
            assertFalse("CREATE" in contract.enabledOperations)
            assertFalse("GET" in contract.enabledOperations)
            assertFalse("PAGE" in contract.enabledOperations)
            assertTrue("UPDATE" in contract.enabledOperations)
            assertTrue("DELETE" in contract.enabledOperations)
        }
    }
}
