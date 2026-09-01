package site.addzero.biz.iot.protocol
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeModelContract

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LowcodeIotProtocolGenerationTest {
    @Test
    fun `generates protocol REST contract from model`() {
        val protocol = runtimeModelContract("iotProtocol")

        assertEquals("/iot/protocol", protocol.path)
        assertEquals(
            "IoT 接入协议。\n\n产品和设备使用协议解析码匹配对应的驱动插件。",
            protocol.modelDescription,
        )
        assertTrue("CREATE" in protocol.enabledOperations)
        assertTrue("UPDATE" in protocol.enabledOperations)
        assertTrue("DELETE" in protocol.enabledOperations)
        assertTrue("GET" in protocol.enabledOperations)
        assertTrue("PAGE" in protocol.enabledOperations)
        assertTrue("SIMPLE_LIST" in protocol.enabledOperations)
        assertTrue(protocol.queryFields.any { field -> field.parameterName == "name" && field.operator == "LIKE" })
        assertTrue(protocol.queryFields.any { field -> field.parameterName == "protocolType" && field.operator == "EQ" })
        assertTrue(protocol.queryFields.any { field -> field.parameterName == "protocolKey" && field.operator == "EQ" })
    }
}
