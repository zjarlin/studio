package site.addzero.biz.iot.alarm
import site.addzero.iot.driver.*

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.alarm.generated.entity.IotFaultAlarm
import site.addzero.biz.iot.alarm.generated.enums.IotFaultAlarmLevel
import site.addzero.biz.iot.alarm.generated.enums.IotFaultAlarmProcessStatus
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.device.generated.entity.IotDeviceCategory
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.entity.service.CrudPageQuery
import java.time.LocalDateTime

class IotFaultAlarmExcelExportImplTest {
    @Test
    fun `exports metadata query result without injecting generated service`() = runBlocking {
        val alarmTime = LocalDateTime.of(2026, 7, 30, 9, 15)
        val alarm = IotFaultAlarm {
            id = 21
            device = IotDevice {
                deviceKey = "DEVICE-001"
                name = "Pump 1"
                address = "North pump room"
                categories = listOf(
                    IotDeviceCategory { name = "Power" },
                    IotDeviceCategory { name = "Pump" },
                )
            }
            alarmLevel = IotFaultAlarmLevel.SERIOUS.name
            alarmContent = "Bearing temperature is too high"
            processor = SystemUser {
                realname = "Operator One"
                mobile = "13800000000"
            }
            this.alarmTime = alarmTime
            processStatus = IotFaultAlarmProcessStatus.PROCESSED.name
        }
        val conditions = mapOf("alarmLevel" to listOf("SERIOUS"))
        val query = CrudPageQuery<IotFaultAlarm> { pageNo, pageSize, actualConditions ->
            assertEquals(1, pageNo)
            assertEquals(-1, pageSize)
            assertEquals(conditions, actualConditions)
            PageResult(listOf(alarm), 1)
        }

        val data = IotFaultAlarmExcelExportImpl().load(query, conditions)

        assertEquals(
            mapOf(
                "id" to 21L,
                "deviceCode" to "DEVICE-001",
                "deviceName" to "Pump 1",
                "categoryNames" to "Power,Pump",
                "alarmLevel" to "严重",
                "alarmContent" to "Bearing temperature is too high",
                "installLocation" to "North pump room",
                "processorName" to "Operator One",
                "processorMobile" to "13800000000",
                "alarmTime" to alarmTime,
                "processStatus" to "已处理",
            ),
            data.rows.single(),
        )
    }
}
