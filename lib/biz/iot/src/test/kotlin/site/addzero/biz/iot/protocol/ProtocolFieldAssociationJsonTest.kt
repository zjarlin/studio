package site.addzero.biz.iot.protocol

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.protocol.generated.entity.IotProtocol
import site.addzero.biz.iot.protocol.generated.entity.IotProtocolField
import site.addzero.platform.web.platformObjectMapper
import tools.jackson.databind.json.JsonMapper

// 关联 id 视图（protocolId）与关联对象（protocol）之间必须能双向互换：
// 前端表单提交 protocolId，接口返回也要能读回 protocolId。
class ProtocolFieldAssociationJsonTest {
    private val mapper: JsonMapper = platformObjectMapper() as JsonMapper

    @Test
    fun `serializes association id field even when only association is loaded`() {
        val field = IotProtocolField {
            id = 1L
            protocol = IotProtocol { id = 5L }
        }

        val root = mapper.readTree(mapper.writeValueAsString(field))

        assertTrue(root.has("protocolId"), "关联已加载时必须能读到 protocolId，实际 JSON：$root")
        assertEquals("5", root["protocolId"].asString())
    }

    @Test
    fun `id only entity is serialized as bare id`() {
        val protocol = IotProtocol { id = 5L }

        assertEquals("\"5\"", mapper.writeValueAsString(protocol))
    }

    @Test
    fun `entity with loaded properties keeps object shape`() {
        val protocol = IotProtocol {
            id = 5L
            name = "Modbus"
        }

        val root = mapper.readTree(mapper.writeValueAsString(protocol))

        assertTrue(root.isObject, "加载了非主键属性时仍应输出对象，实际：$root")
        assertEquals("5", root["id"].asString())
        assertEquals("Modbus", root["name"].asString())
    }

    @Test
    fun `nested id only association is serialized as bare id`() {
        val field = IotProtocolField {
            id = 1L
            protocol = IotProtocol { id = 5L }
        }

        val root = mapper.readTree(mapper.writeValueAsString(field))

        assertTrue(root["protocol"].isString, "id-only 关联应写裸 id，实际：$root")
        assertEquals("5", root["protocol"].asString())
        assertEquals("5", root["protocolId"].asString())
    }

    @Test
    fun `does not duplicate association id field when id view is loaded`() {
        val field = IotProtocolField {
            id = 1L
            protocolId = 5L
            protocol = IotProtocol { id = 5L }
        }

        val json = mapper.writeValueAsString(field)
        assertEquals(1, Regex("\"protocolId\"").findAll(json).count(), "protocolId 只应出现一次，实际：$json")
    }

    @Test
    fun `deserializes association id field into association`() {
        val field = mapper.readValue("""{"protocolId":"5"}""", IotProtocolField::class.java)

        assertEquals(5L, field.protocol?.id, "提交 protocolId 必须落到 protocol 关联上")
    }
}
