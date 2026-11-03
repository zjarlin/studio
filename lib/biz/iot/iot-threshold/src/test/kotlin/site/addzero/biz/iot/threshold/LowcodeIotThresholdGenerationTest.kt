package site.addzero.biz.iot.threshold
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeModelContract


import site.addzero.biz.iot.threshold.generated.entity.*
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.kt.newKSqlClient
import org.junit.jupiter.api.Assertions.assertDoesNotThrow
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LowcodeIotThresholdGenerationTest {
    @Test
    fun `initializes threshold Jimmer metadata`() {
        val immutableType = ImmutableType.get(IotThresholdConfig::class.java)

        assertEquals("deviceTypeDO", immutableType.getProp("deviceTypeDO").name)
        assertDoesNotThrow { newKSqlClient {} }
    }

    @Test
    fun `generates complete threshold CRUD from model and KDoc`() {
        val contract = runtimeModelContract("iotThresholdConfig")

        assertEquals("/iot/threshold-config", contract.path)
        assertEquals("IoT 阈值配置。", contract.modelDescription)
        assertEquals("同比环比阈值。", contract.properties.single { it.name == "cacle" }.description)
        listOf("CREATE", "UPSERT", "UPDATE", "DELETE", "DELETE_LIST", "GET", "PAGE", "SIMPLE_LIST")
            .forEach { operation -> assertTrue(operation in contract.enabledOperations, operation) }
    }
}
