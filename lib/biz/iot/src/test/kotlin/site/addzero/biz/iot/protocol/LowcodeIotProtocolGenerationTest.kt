package site.addzero.biz.iot.protocol
import site.addzero.iot.driver.*

import site.addzero.biz.iot.runtimeModelContract

import org.babyfish.jimmer.meta.ImmutableType
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.protocol.generated.entity.IotProtocolField

class LowcodeIotProtocolGenerationTest {
    @Test
    fun `protocol catalog exposes maintenance operations`() {
        val protocol = runtimeModelContract("iotProtocol")

        assertEquals("/iot/protocol", protocol.path)
        assertEquals(
            "IoT 接入协议。\n\n产品和设备使用协议解析码匹配对应的驱动插件。",
            protocol.modelDescription,
        )
        // 协议目录已从只读升级为可维护（内置协议仍由服务端拒绝删除）。
        assertEquals(
            setOf("GET", "PAGE", "SIMPLE_LIST", "LIST_BY_CONDITION", "CREATE", "UPDATE", "DELETE"),
            protocol.enabledOperations.toSet(),
        )
        assertTrue("GET" in protocol.enabledOperations)
        assertTrue("PAGE" in protocol.enabledOperations)
        assertTrue("SIMPLE_LIST" in protocol.enabledOperations)
        assertTrue("CREATE" in protocol.enabledOperations)
        assertTrue("UPDATE" in protocol.enabledOperations)
        assertTrue("DELETE" in protocol.enabledOperations)
        assertTrue(protocol.queryFields.any { field -> field.parameterName == "name" && field.operator == "LIKE" })
        assertTrue(protocol.queryFields.any { field -> field.parameterName == "protocolType" && field.operator == "EQ" })
        assertTrue(protocol.queryFields.any { field -> field.parameterName == "protocolKey" && field.operator == "EQ" })
    }

    @Test
    fun `protocol field fake foreign key keeps association nullable with non null input`() {
        val type = ImmutableType.get(IotProtocolField::class.java)
        val protocol = type.getProp("protocol")
        val protocolId = type.getProp("protocolId")

        // 假外键（foreignKeyType = FAKE）上的引用关联必须可空，否则 Jimmer 建立运行时模型时直接拒绝；
        // 必填语义由 @ManyToOne(inputNotNull = true) 承担。
        assertTrue(protocol.isNullable)
        assertTrue(protocol.isInputNotNull)
        // 共列 id 视图的可空性必须与所属关联完全一致。
        assertTrue(protocolId.isNullable)
    }
}
