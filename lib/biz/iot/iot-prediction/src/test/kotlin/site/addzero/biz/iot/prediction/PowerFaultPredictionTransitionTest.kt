package site.addzero.biz.iot.prediction
import site.addzero.iot.driver.*

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import site.addzero.platform.core.ValidationException

class PowerFaultPredictionTransitionTest {
    @Test
    fun `starts only from pending status`() {
        requirePowerFaultPredictionStart(POWER_FAULT_PREDICTION_PENDING)

        val error = assertThrows<ValidationException> {
            requirePowerFaultPredictionStart(POWER_FAULT_PREDICTION_PROCESSING)
        }

        assertTrue(error.message.orEmpty().contains("当前状态：处理中"))
        assertTrue(error.message.orEmpty().contains("下一步：调用完成处理接口"))
    }

    @Test
    fun `completes only from processing status`() {
        requirePowerFaultPredictionCompletion(POWER_FAULT_PREDICTION_PROCESSING)

        val error = assertThrows<ValidationException> {
            requirePowerFaultPredictionCompletion(POWER_FAULT_PREDICTION_PROCESSED)
        }
        assertTrue(error.message.orEmpty().contains("当前状态：已处理"))
    }
}
