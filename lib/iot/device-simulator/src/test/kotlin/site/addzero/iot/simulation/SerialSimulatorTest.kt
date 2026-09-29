package site.addzero.iot.simulation

import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.*
import site.addzero.iot.reader.DeviceClients
import java.util.UUID

class SerialSimulatorTest {
    @Test
    fun `串口参数透传且重复启动不会破坏已运行端口`() = runBlocking {
        val engine = DeviceSimulators.create()
        val config = SimulationConfiguration("modbus-rtu", listOf(SimulationPoint("value", "holding-register:1:INT", 42)),
            serial = SerialSimulationOptions(baudRate = 19200, stopBits = 2, virtualPortKey = UUID.randomUUID().toString()))
        val server = engine.start(config)
        try {
            assertTrue(server.connectionString.contains("serial.baud-rate=19200"))
            assertTrue(server.connectionString.contains("serial.stop-bits=2"))
            assertThrows(Exception::class.java) { runBlocking { engine.start(config) } }
            val session = DeviceClients.create().connect(DeviceConnection(server.connectionString))
            try {
                val reading = session.read(listOf(DeviceAddress("value", config.points.single().address))).single()
                assertEquals("OK", reading.quality)
                assertEquals(42, (reading.value as Number).toInt())
            } finally { session.close() }
        } finally { server.stop() }
    }

    @Test
    fun `独立采集和控制客户端共享串口总线且关闭互不影响`() = runBlocking {
        val engine = DeviceSimulators.create()
        val config = SimulationConfiguration("modbus-rtu", listOf(SimulationPoint("value", "holding-register:1:INT", 42)))
        val server = engine.start(config)
        val connection = DeviceConnection(server.connectionString)
        try {
            val collector = DeviceClients.create().connect(connection)
            val control = DeviceClients.create().connect(connection.copy(timeoutMillis = 3000))
            try {
                listOf(async { repeat(5) { assertEquals("OK", collector.read(listOf(DeviceAddress("value", config.points[0].address))).single().quality) } },
                    async { repeat(5) { assertEquals("OK", control.write(listOf(DeviceWrite("value", config.points[0].address, 73))).single().quality) } }).awaitAll()
                control.close()
                val reading = collector.read(listOf(DeviceAddress("value", config.points[0].address))).single()
                assertEquals(73, (reading.value as Number).toInt())
                assertEquals(73, (server.snapshot()["value"] as Number).toInt())
            } finally { collector.close(); control.close() }
        } finally { server.stop() }
    }

    @Test
    fun `无效串口参数和未安装的服务传输方式不能静默忽略`() {
        assertThrows(IllegalArgumentException::class.java) { SerialSimulationOptions(baudRate = 0) }
        assertThrows(IllegalArgumentException::class.java) { SerialSimulationOptions(parity = "unknown") }
        assertThrows(IllegalArgumentException::class.java) { SerialSimulationOptions(stopBits = 3) }
        val config = SimulationConfiguration("modbus-rtu", listOf(SimulationPoint("value", "holding-register:1:INT", 42)))
        assertThrows(IllegalArgumentException::class.java) { DeviceSimulators.create().prepare(config.copy(serial = SerialSimulationOptions(dataBits = 7))) }
        assertThrows(IllegalArgumentException::class.java) { DeviceSimulators.create().prepare(config.copy(transport = "udp")) }
    }
}
