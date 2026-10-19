package site.addzero.biz.iot.alarm
import site.addzero.iot.driver.*

import site.addzero.biz.iot.alarm.generated.entity.IotFaultAlarm
import site.addzero.biz.iot.runtimeModelContract
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.toCrudExcelSpec
import site.addzero.platform.persistence.model.BaseTenant

class LowcodeIotFaultAlarmGenerationTest {
    @Test
    fun `故障告警组合租户基模型`() {
        assertTrue(BaseTenant::class.java.isAssignableFrom(IotFaultAlarm::class.java))
        assertFalse(IotFaultAlarm::class.java.declaredMethods.any { method -> method.name == "getTenantId" })
    }

    @Test
    fun `generates generic routes and OpenAPI contract from model KDoc`() {
        val contract = runtimeModelContract("iotFaultAlarm")

        assertEquals("/iot/fault-alarm", contract.path)
        assertEquals("IoT 设备故障告警记录。", contract.modelDescription)
        assertEquals(
            "告警内容。",
            contract.properties.single { property -> property.name == "alarmContent" }.description,
        )
        assertTrue("CREATE" in contract.enabledOperations)
        assertTrue("GET" in contract.enabledOperations)
        assertTrue("PAGE" in contract.enabledOperations)
        assertTrue("device.categories.name" in contract.fetchPaths)
        assertEquals("device.name", contract.queryFields.single { it.parameterName == "deviceName" }.propertyName)
        assertEquals("device.deviceKey", contract.queryFields.single { it.parameterName == "deviceCode" }.propertyName)
        assertEquals("LIKE", contract.queryFields.single { it.parameterName == "deviceName" }.operator)
        assertTrue(checkNotNull(contract.excel).customExport)
        assertTrue(checkNotNull(contract.excel).exportEnabled)
        assertTrue(checkNotNull(contract.excel).importEnabled)
        assertEquals("IoT故障告警记录.xls", checkNotNull(contract.excel).fileName)
        assertEquals("IotFaultAlarm导入模板.xls", checkNotNull(contract.excel).templateFileName)
        assertTrue(checkNotNull(contract.excel).importColumns.any { column -> column.name == "alarmContent" })
        assertEquals(
            listOf(
                "id",
                "deviceCode",
                "deviceName",
                "categoryNames",
                "alarmLevel",
                "alarmContent",
                "installLocation",
                "processorName",
                "processorMobile",
                "alarmTime",
                "processStatus",
            ),
            checkNotNull(contract.excel).exportColumns.map { column -> column.name },
        )
        assertTrue(checkNotNull(contract.excel).toCrudExcelSpec().customExport)
    }
}
