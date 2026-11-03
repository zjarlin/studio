package site.addzero.biz.iot.prediction
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeModelContract

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LowcodePowerFaultPredictionGenerationTest {
    @Test
    fun `custom export columns come from lowcode metadata`() {
        val excel = checkNotNull(runtimeModelContract("powerFaultPrediction").excel)

        assertTrue(excel.customExport)
        assertEquals(
            listOf(
                "predictionCode",
                "deviceId",
                "deviceKey",
                "deviceName",
                "categoryNames",
                "predictionLevel",
                "predictionContent",
                "installLocation",
                "processorName",
                "processorMobile",
                "predictionTime",
                "processStatus",
            ),
            excel.exportColumns.map { column -> column.name },
        )
    }
}
