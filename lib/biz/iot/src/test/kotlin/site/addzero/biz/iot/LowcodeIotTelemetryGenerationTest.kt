package site.addzero.biz.iot
import site.addzero.iot.driver.*

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LowcodeIotTelemetryGenerationTest {
    @Test
    fun `generates device event REST contract from model`() {
        val contract = runtimeModelContract("iotDeviceEvent")

        assertEquals("/iot/device-event", contract.path)
        assertEquals("IoT 设备事件记录。", contract.modelDescription)
        assertTrue("PAGE" in contract.enabledOperations)
        assertTrue(contract.fetchPaths.containsAll(listOf("device.id", "deviceId")))
        assertTrue(contract.queryFields.any { field ->
            field.parameterName == "eventType" && field.operator == "EQ"
        })
        assertTrue(contract.queryFields.any { field ->
            field.parameterName == "eventTime" &&
                field.operator == "BETWEEN" &&
                field.endParameterName == "eventTimeEnd"
        })
    }

    @Test
    fun `generates device command log REST contract from model`() {
        val contract = runtimeModelContract("iotDeviceCommandLog")

        assertEquals("/iot/device-command-log", contract.path)
        assertEquals("IoT 设备命令下发日志。", contract.modelDescription)
        assertTrue("PAGE" in contract.enabledOperations)
        assertTrue(contract.fetchPaths.contains("thingModel.identifier"))
        assertTrue(contract.excludePaths.contains("thingModel.protocolSpec"))
        assertTrue(contract.queryFields.any { field ->
            field.parameterName == "success" && field.operator == "EQ"
        })
        assertTrue(contract.queryFields.none { field -> field.parameterName == "createTime" })
    }
}
