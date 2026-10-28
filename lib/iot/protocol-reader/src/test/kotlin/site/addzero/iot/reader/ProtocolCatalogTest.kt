package site.addzero.iot.reader

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.iot.device.DeviceOperation

/**
 * 协议目录的能力声明必须与「实测能不能读到值」一致。
 *
 * 这里守的是界面契约：目录里声明 READ 的驱动，界面上就会出现「试读」；
 * 一旦声明了却连不上，用户配完只会得到一个永远失败的按钮。
 */
class ProtocolCatalogTest {
    private val protocols = DeviceClients.create().protocols()

    @Test
    fun `ProtoForge 已实测可读的驱动声明读能力`() {
        // 每个条目都在 docs/iot-refactor/protocol-coverage.md 有对应实测记录。
        listOf(
            "plc4x:modbus-tcp", "plc4x:modbus-rtu", "plc4x:s7", "plc4x:slmp", "plc4x:logix",
            "opcua", "mqtt", "http-json", "mtconnect", "coap", "bacnet",
            "fins", "dlt645", "cjt188", "mewtocol", "mtsics", "custom-tcp", "custom-udp", "iec61850",
        ).forEach { driverId ->
            val protocol = protocols.single { it.driverId == driverId }
            assertTrue(DeviceOperation.READ in protocol.operations, "$driverId 应声明 READ：${protocol.operations}")
            assertNotNull(protocol.connectionExample, "$driverId 缺少连接示例")
            assertNotNull(protocol.addressExample, "$driverId 缺少地址示例")
        }
    }

    @Test
    fun `握手失败的驱动只保留示例不声明读写`() {
        listOf("plc4x:ab-eth", "plc4x:eip").forEach { driverId ->
            val protocol = protocols.single { it.driverId == driverId }
            assertFalse(DeviceOperation.READ in protocol.operations, "$driverId 不应声明 READ")
            assertFalse(DeviceOperation.WRITE in protocol.operations, "$driverId 不应声明 WRITE")
            assertFalse(DeviceOperation.OBSERVE in protocol.operations, "$driverId 不应声明 OBSERVE")
            // 仍然能填、能离线校验地址。
            assertNotNull(protocol.addressExample, "$driverId 仍应保留地址示例")
        }
    }

    @Test
    fun `IEC104 只订阅不单次读`() {
        val protocol = protocols.single { it.driverId == "plc4x:iec-60870-5-104" }
        assertEquals(setOf(DeviceOperation.OBSERVE), protocol.operations)
        assertTrue(protocol.subscriptionBased)
    }

    @Test
    fun `示例地址都能被实际安装的驱动离线解析`() {
        protocols.filter { it.driverId.startsWith("plc4x:") }.forEach { protocol ->
            val connection = site.addzero.iot.device.DeviceConnection(
                requireNotNull(protocol.connectionExample) { "${protocol.driverId} 缺少连接示例" },
                protocol.driverId,
            )
            val address = site.addzero.iot.device.DeviceAddress("point", requireNotNull(protocol.addressExample) { "${protocol.driverId} 缺少地址示例" })
            DeviceClients.create().validate(connection, listOf(address))
        }
    }
}
