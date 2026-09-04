package site.addzero.biz.iot.prediction
import site.addzero.iot.driver.*


import site.addzero.biz.iot.prediction.generated.entity.*
import org.koin.core.annotation.Single
import site.addzero.platform.crud.excel.model.CrudExcelExportData
import site.addzero.platform.crud.excel.service.CrudExcelExportSpi
import site.addzero.platform.crud.entity.service.CrudPageQuery

/** 故障预警 Excel 导出投影。 */
@Single
class PowerFaultPredictionExcelExportImpl : CrudExcelExportSpi<PowerFaultPrediction> {
    override val entityClass = PowerFaultPrediction::class

    override suspend fun load(
        query: CrudPageQuery<PowerFaultPrediction>,
        conditions: Map<String, List<String>>,
    ): CrudExcelExportData {
        val predictions = query.page(1, -1, conditions).list
        return CrudExcelExportData(
            rows = predictions.map(PowerFaultPrediction::toExportRow),
        )
    }
}

private fun PowerFaultPrediction.toExportRow(): Map<String, Any?> = mapOf(
    "predictionCode" to predictionCode,
    "deviceId" to device?.id,
    "deviceKey" to device?.deviceKey,
    "deviceName" to device?.name,
    "categoryNames" to device?.categories.orEmpty().mapNotNull { category -> category.name }.joinToString(","),
    "predictionLevel" to predictionLevel.toFaultLevelLabel(),
    "predictionContent" to predictionContent,
    "installLocation" to device?.address,
    "processorName" to processor?.realname,
    "processorMobile" to processor?.mobile,
    "predictionTime" to predictionTime,
    "processStatus" to processStatus.toProcessStatusLabel(),
)

private fun String?.toFaultLevelLabel(): String? = when (this) {
    "0" -> "INFO"
    "1" -> "WARN"
    "2" -> "ERROR"
    else -> this
}

private fun String?.toProcessStatusLabel(): String? = when (this) {
    POWER_FAULT_PREDICTION_PENDING -> "未处理"
    POWER_FAULT_PREDICTION_PROCESSING -> "处理中"
    POWER_FAULT_PREDICTION_PROCESSED -> "已处理"
    else -> this
}
