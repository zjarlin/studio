package site.addzero.biz.iot.repair
import site.addzero.iot.driver.*

import site.addzero.biz.iot.repair.task.adapter.IotRepairTaskExcelExportImpl




import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.iot.repair.generated.entity.*
import site.addzero.biz.iot.repair.task.generated.entity.*
import site.addzero.biz.iot.device.generated.entity.*
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.device.generated.entity.IotDevice
import site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.entity.service.CrudPageQuery
import site.addzero.dictionary.translation.DictionaryLabelProvider
import site.addzero.dictionary.translation.DictionaryLookup
import java.time.LocalDateTime

class IotRepairTaskExcelExportImplTest {
    @Test
    fun `exports legacy repair columns with runtime dictionary labels`() = runBlocking {
        val createTime = LocalDateTime.of(2026, 7, 30, 10, 30)
        val task = IotRepairTask {
            id = 21
            this.createTime = createTime
            workOrderStatus = IotWorkOrderStatus.PROCESSING
            malfunction = IotMalfunction {
                orderNo = "WX-20260730-001"
                device = IotDevice {
                    name = "一号水泵"
                    deviceKey = "DEVICE-001"
                }
                faultLocation = "北侧泵房"
                urgentStatus = "URGENT"
                reportUser = SystemUser {
                    workNo = "W001"
                    mobile = "13800000000"
                }
            }
        }
        val dictionary = RecordingDictionaryLabelProvider()
        val provider = IotRepairTaskExcelExportImpl(dictionary)
        var requestedPageNo: Int? = null
        var requestedPageSize: Int? = null
        var requestedConditions: Map<String, List<String>> = emptyMap()

        val data = provider.load(
            query = CrudPageQuery { pageNo, pageSize, conditions ->
                requestedPageNo = pageNo
                requestedPageSize = pageSize
                requestedConditions = conditions
                PageResult(listOf(task), 1)
            },
            conditions = mapOf(
                "keyword" to listOf("泵房"),
                "taskStatus" to listOf("1"),
                "malfunctionId" to listOf("11"),
            ),
        )

        assertEquals(
            mapOf(
                "orderNo" to "WX-20260730-001",
                "deviceName" to "一号水泵",
                "deviceKey" to "DEVICE-001",
                "faultLocation" to "北侧泵房",
                "urgentStatus" to "紧急",
                "workOrderStatus" to "处理中",
                "reporterWorkNo" to "W001",
                "reporterMobile" to "13800000000",
                "createTime" to createTime,
            ),
            data.rows.single(),
        )
        assertEquals(1, requestedPageNo)
        assertEquals(-1, requestedPageSize)
        assertEquals(
            mapOf(
                "keyword" to listOf("泵房"),
                "taskStatus" to listOf("1"),
                "malfunctionId" to listOf("11"),
            ),
            requestedConditions,
        )
        assertEquals(
            setOf(
                DictionaryLookup("iot_malfunction_urgent_status", "URGENT"),
                DictionaryLookup("iot_work_order_status", "1"),
            ),
            dictionary.lookups,
        )
    }
}

private class RecordingDictionaryLabelProvider : DictionaryLabelProvider {
    var lookups: Set<DictionaryLookup> = emptySet()

    override suspend fun findLabels(lookups: Set<DictionaryLookup>): Map<DictionaryLookup, String> {
        this.lookups = lookups
        return mapOf(
            DictionaryLookup("iot_malfunction_urgent_status", "URGENT") to "紧急",
            DictionaryLookup("iot_work_order_status", "1") to "处理中",
        )
    }
}
