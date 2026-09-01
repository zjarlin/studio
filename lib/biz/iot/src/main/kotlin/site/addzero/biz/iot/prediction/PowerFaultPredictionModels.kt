package site.addzero.biz.iot.prediction
import site.addzero.iot.driver.*

import site.addzero.platform.core.ValidationException

internal fun requirePowerFaultPredictionStart(currentStatus: String?) {
    if (currentStatus == POWER_FAULT_PREDICTION_PENDING) {
        return
    }
    throwPowerFaultPredictionStatusError(currentStatus)
}

internal fun requirePowerFaultPredictionCompletion(currentStatus: String?) {
    if (currentStatus != POWER_FAULT_PREDICTION_PROCESSING) {
        throwPowerFaultPredictionStatusError(currentStatus)
    }
}

private fun throwPowerFaultPredictionStatusError(status: String?): Nothing {
    val message = when (status) {
        POWER_FAULT_PREDICTION_PENDING -> "当前状态：未处理；下一步：调用开始处理接口"
        POWER_FAULT_PREDICTION_PROCESSING -> "当前状态：处理中；下一步：调用完成处理接口"
        POWER_FAULT_PREDICTION_PROCESSED -> "当前状态：已处理；无需重复处理"
        else -> "当前状态：${status ?: "未知"}；请先校正故障预警处理状态"
    }
    throw ValidationException(message)
}

internal const val POWER_FAULT_PREDICTION_PENDING = "0"
internal const val POWER_FAULT_PREDICTION_PROCESSING = "1"
internal const val POWER_FAULT_PREDICTION_PROCESSED = "2"
