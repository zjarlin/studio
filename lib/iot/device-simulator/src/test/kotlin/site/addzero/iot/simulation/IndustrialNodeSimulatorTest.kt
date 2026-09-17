package site.addzero.iot.simulation

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.*
import site.addzero.iot.reader.DeviceClients

class IndustrialNodeSimulatorTest {
    @Test
    fun `PLC4X 客户端连接 JVM OPC UA 服务并读写实际节点`() = runBlocking {
        val server = DeviceSimulators.create().start(SimulationConfiguration("opcua", listOf(
            SimulationPoint("temperature", "ns=2;s=Temperature", 23.5, dataType = "Double"),
            SimulationPoint("counter", "ns=2;s=Counter", 17, dataType = "UInt16"),
        )))
        try {
            val session = DeviceClients.create().connect(DeviceConnection(server.connectionString, driverId = "plc4x:opcua", timeoutMillis = 5000))
            try {
                val values = session.read(listOf(DeviceAddress("temperature", "ns=2;s=Temperature"), DeviceAddress("counter", "ns=2;s=Counter")))
                assertTrue(values.all { it.quality == "OK" }, values.toString())
                assertEquals(23.5, (values.first().value as Number).toDouble())
                val write = session.write(listOf(DeviceWrite("temperature", "ns=2;s=Temperature", 31.5))).single()
                assertEquals("OK", write.quality, write.error)
                assertEquals(31.5, (server.snapshot()["temperature"] as Number).toDouble())
            } finally { session.close() }
        } finally { server.stop() }
    }
}
