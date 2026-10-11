package site.addzero.iot.reader

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceConnection

class AddressEditorCompatibilityTest {
    @Test
    fun `BACnet 目录由已安装适配器提供且示例可离线校验`() {
        val client = DeviceClients.create()
        val protocol = client.protocols().single { it.driverId == "bacnet" }
        val address = DeviceAddress("temperature", requireNotNull(protocol.addressExample))
        client.validate(DeviceConnection(requireNotNull(protocol.connectionExample), protocol.driverId), listOf(address))
        assertEquals("bacnet", protocol.code)
        assertEquals(listOf("udp"), protocol.transports)
    }

    @Test
    fun `界面地址样本由实际安装的驱动离线校验`() {
        val client = DeviceClients.create()
        val resource = requireNotNull(javaClass.getResourceAsStream("/address-editor-cases.tsv"))
        val cases = resource.bufferedReader().use { it.readLines() }
        cases.filter(String::isNotBlank).forEach { line ->
            val (protocol, driver, address) = line.split('\t')
            val endpoint = if (driver == "opcua") "opc.tcp://127.0.0.1:4840" else requireNotNull(protocolExamples[protocol]).first
            val connection = DeviceConnection(endpoint, driver)
            client.validate(connection, listOf(DeviceAddress("point", address)))
        }
    }

    @Test
    fun `寄存器编号和从站覆盖在驱动内转换为报文上下文`() {
        val driver = discoverDrivers().getDriver("modbus-tcp")
        val tag = driver.prepareTag("holding-register:419:REAL{unit-id: 7, byte-order: 'LITTLE_ENDIAN'}")
        assertEquals(418, tag.javaClass.getMethod("getAddress").invoke(tag))
        assertEquals(7.toShort(), tag.javaClass.getMethod("getUnitId").invoke(tag))
        assertEquals("LITTLE_ENDIAN", tag.javaClass.getMethod("getByteOrder").invoke(tag).toString())
    }

    @Test
    fun `S7 示例使用 SDK 定义的传输参数命名空间`() {
        val s7 = DeviceClients.create().protocols().single { it.driverId == "plc4x:s7" }
        assertTrue(s7.options.any { it.name == "cotp.remote-rack" && it.transport == "cotp" }, "S7 参数：${s7.options}；传输：${s7.transports}")
        assertTrue(s7.options.any { it.name == "cotp.remote-slot" && it.transport == "cotp" })
        val example = requireNotNull(s7.connectionExample)
        assertTrue(example.contains("?cotp.remote-rack=0&cotp.remote-slot=1"))
    }

    @Test
    fun `传输选项使用完整 URL 键且不与协议参数重名`() {
        val protocols = DeviceClients.create().protocols().filter { it.driverId.startsWith("plc4x:") }
        protocols.forEach { protocol ->
            protocol.options.filter { it.transport != null }.forEach { option ->
                assertTrue(option.name.startsWith("${option.transport}."), "缺少命名空间：${protocol.code} ${option.name}")
            }
            assertEquals(protocol.options.size, protocol.options.map { it.name }.distinct().size, "参数重名：${protocol.code}")
        }
        val rtu = protocols.single { it.code == "modbus-rtu" }
        assertTrue(rtu.options.any { it.name == "serial.baud-rate" && it.transport == "serial" })
    }
}
