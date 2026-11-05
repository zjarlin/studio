package site.addzero.biz.iot.assembly

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.DeviceOperation
import site.addzero.iot.device.DeviceProtocol

class ComponentProtocolTest {
    private val model = """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Meter","properties":{"temperature":{"type":"number","readOnly":true}}}"""
    private val driver = DeviceProtocol("example", "Example", "example", setOf(DeviceOperation.READ))
    private val profile = ComponentProtocolConfiguration("example", "example",
        listOf(ComponentPropertyConfiguration("temperature", readAddress = "temperature", scale = 0.1)))
    private val component = ComponentConfiguration(key = "meter", instanceKey = "main", title = "Meter", modelId = "1", protocol = profile)
    private val connection = ConnectionConfiguration("draft:site", "Site", "example", "example", "example://device")

    @Test
    fun `产品只保存协议和映射不能携带现场连接`() {
        val template = AssemblyConfiguration("0", components = listOf(component))
        assertEquals(template, prepare(AssemblyKind.PRODUCT, template))
        assertThrows(IllegalArgumentException::class.java) { prepare(AssemblyKind.PRODUCT, template.copy(connections = listOf(connection))) }
        assertThrows(IllegalArgumentException::class.java) { prepare(AssemblyKind.PRODUCT, template.copy(components = listOf(component.copy(connectionId = connection.id)))) }
    }

    @Test
    fun `绑定后自动实例化映射重复保存保留点位身份及设备覆盖`() {
        val draft = AssemblyConfiguration("0", components = listOf(component.copy(connectionId = connection.id)), connections = listOf(connection))
        val prepared = prepare(AssemblyKind.DEVICE, draft)
        val point = prepared.properties.single()
        assertEquals("meter.main.temperature", point.key)
        assertEquals(connection.id, point.connectionId)
        assertEquals(0.1, point.scale)
        val edited = prepared.copy(properties = listOf(point.copy(id = "42", readAddress = "other", scale = 2.0)))
        assertEquals(edited, prepare(AssemblyKind.DEVICE, edited))
    }

    @Test
    fun `组件只能绑定匹配协议缺失连接不能启用`() {
        val draft = AssemblyConfiguration("0", components = listOf(component))
        assertEquals(draft, prepare(AssemblyKind.DEVICE, draft))
        assertThrows(IllegalArgumentException::class.java) { prepare(AssemblyKind.DEVICE, draft.copy(enabled = true)) }
        assertThrows(IllegalArgumentException::class.java) {
            prepare(AssemblyKind.DEVICE, draft.copy(components = listOf(component.copy(connectionId = connection.id)),
                connections = listOf(connection.copy(protocolCode = "other"))))
        }
    }

    @Test
    fun `拒绝模型不存在的映射和只读属性写地址`() {
        for (point in listOf(ComponentPropertyConfiguration("missing", "address"), ComponentPropertyConfiguration("temperature", writeAddress = "address"))) {
            val invalid = component.copy(protocol = profile.copy(properties = listOf(point)))
            assertThrows(IllegalArgumentException::class.java) { prepare(AssemblyKind.PRODUCT, AssemblyConfiguration("0", components = listOf(invalid))) }
        }
    }

    private fun prepare(kind: AssemblyKind, input: AssemblyConfiguration) = componentProtocols(kind, input, listOf(driver)) { model }
}
