package site.addzero.biz.iot.alarm
import site.addzero.iot.driver.*

import org.koin.core.annotation.Single
import site.addzero.biz.iot.alarm.generated.entity.IotFaultAlarm
import site.addzero.biz.iot.alarm.generated.enums.IotFaultAlarmLevel
import site.addzero.biz.iot.alarm.generated.enums.IotFaultAlarmProcessStatus
import site.addzero.platform.crud.excel.model.CrudExcelExportData
import site.addzero.platform.crud.excel.service.CrudExcelExportSpi
import site.addzero.platform.crud.entity.service.CrudPageQuery

/** 依据元数据查询结果补充故障告警导出的关联字段投影。 */
@Single
class IotFaultAlarmExcelExportImpl : CrudExcelExportSpi<IotFaultAlarm> {
    override val entityClass = IotFaultAlarm::class

    override suspend fun load(
        query: CrudPageQuery<IotFaultAlarm>,
        conditions: Map<String, List<String>>,
    ): CrudExcelExportData = CrudExcelExportData(
        rows = query.page(1, -1, conditions).list.map(IotFaultAlarm::toExportRow),
    )
}

private fun IotFaultAlarm.toExportRow(): Map<String, Any?> = mapOf(
    "id" to id,
    "deviceCode" to device?.deviceKey,
    "deviceName" to device?.name,
    "categoryNames" to device?.categories.orEmpty().mapNotNull { category -> category.name }.joinToString(","),
    "alarmLevel" to alarmLevel.alarmLevelDescription(),
    "alarmContent" to alarmContent,
    "installLocation" to device?.address,
    "processorName" to (processor?.realname ?: processor?.nickname ?: processor?.username),
    "processorMobile" to processor?.mobile,
    "alarmTime" to alarmTime,
    "processStatus" to processStatus.processStatusDescription(),
)

private fun String?.alarmLevelDescription(): String? =
    this?.let { value -> IotFaultAlarmLevel.entries.firstOrNull { level -> level.name == value }?.description ?: value }

private fun String?.processStatusDescription(): String? =
    this?.let { value ->
        IotFaultAlarmProcessStatus.entries.firstOrNull { status -> status.name == value }?.description ?: value
    }
