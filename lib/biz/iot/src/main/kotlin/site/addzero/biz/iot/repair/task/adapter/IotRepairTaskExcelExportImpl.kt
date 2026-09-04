package site.addzero.biz.iot.repair.task.adapter
import site.addzero.iot.driver.*


import site.addzero.biz.iot.repair.generated.entity.*
import site.addzero.biz.iot.repair.task.generated.entity.*
import org.koin.core.annotation.Single
import site.addzero.platform.crud.excel.model.CrudExcelExportData
import site.addzero.platform.crud.excel.service.CrudExcelExportSpi
import site.addzero.platform.crud.entity.service.CrudPageQuery
import site.addzero.dictionary.translation.DictionaryLabelProvider
import site.addzero.dictionary.translation.DictionaryLookup

/** 生成维修任务关联字段 Excel 导出。 */
@Single
class IotRepairTaskExcelExportImpl(
    private val dictionaryLabelProvider: DictionaryLabelProvider,
) : CrudExcelExportSpi<IotRepairTask> {
    override val entityClass = IotRepairTask::class

    override suspend fun load(
        query: CrudPageQuery<IotRepairTask>,
        conditions: Map<String, List<String>>,
    ): CrudExcelExportData {
        val tasks = query.page(1, -1, conditions).list
        val labels = dictionaryLabelProvider.findLabels(tasks.dictionaryLookups())
        return CrudExcelExportData(
            rows = tasks.map { task -> task.toExportRow(labels) },
        )
    }
}

private fun IotRepairTask.toExportRow(labels: Map<DictionaryLookup, String>): Map<String, Any?> {
    val urgentStatus = malfunction?.urgentStatus
    val urgentStatusLabel = urgentStatus?.let { value ->
        labels[DictionaryLookup(URGENT_STATUS_DICT, value)] ?: value
    }
    val statusLabel = workOrderStatus?.let { value ->
        labels[DictionaryLookup(WORK_ORDER_STATUS_DICT, value.code)] ?: value.description
    }
    return mapOf(
        "orderNo" to malfunction?.orderNo,
        "deviceName" to malfunction?.device?.name,
        "deviceKey" to malfunction?.device?.deviceKey,
        "faultLocation" to malfunction?.faultLocation,
        "urgentStatus" to urgentStatusLabel,
        "workOrderStatus" to statusLabel,
        "reporterWorkNo" to malfunction?.reportUser?.workNo,
        "reporterMobile" to malfunction?.reportUser?.mobile,
        "createTime" to createTime,
    )
}

private fun List<IotRepairTask>.dictionaryLookups(): Set<DictionaryLookup> {
    val lookups = linkedSetOf<DictionaryLookup>()
    forEach { task ->
        task.malfunction?.urgentStatus?.let { value ->
            lookups += DictionaryLookup(URGENT_STATUS_DICT, value)
        }
        task.workOrderStatus?.let { value ->
            lookups += DictionaryLookup(WORK_ORDER_STATUS_DICT, value.code)
        }
    }
    return lookups
}

private const val URGENT_STATUS_DICT = "iot_malfunction_urgent_status"
private const val WORK_ORDER_STATUS_DICT = "iot_work_order_status"
