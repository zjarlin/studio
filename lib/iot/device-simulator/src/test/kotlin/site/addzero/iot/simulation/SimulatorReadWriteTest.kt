package site.addzero.iot.simulation

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import site.addzero.iot.device.*
import site.addzero.iot.reader.DeviceClients

class SimulatorReadWriteTest {
    @Test
    fun `S7 非零位偏移的初值和写回必须与服务端一致`() = runBlocking {
        val python = System.getenv("IOT_SIMULATOR_PYTHON")
        assumeTrue(python != null)
        val engine = DeviceSimulators.create(SimulatorRuntimeOptions(requireNotNull(python)))
        val points = listOf("M0.0", "M0.3", "Q0.1", "Q0.2", "Q0.3", "Q1.7", "I0.5", "DB1.DBX2.6")
            .mapIndexed { index, address -> SimulationPoint("p$index", address, true, dataType = "BOOL") }
        val config = engine.prepare(SimulationConfiguration("s7", points))
        val device = engine.start(config)
        try {
            val session = DeviceClients.create().connect(DeviceConnection(device.connectionString, timeoutMillis = 15000))
            try {
                val addresses = config.points.map { DeviceAddress(it.identifier, it.address) }
                val initial = session.read(addresses)
                assertTrue(initial.all { it.quality == "OK" && it.value == true }, initial.toString())
                val writes = config.points.map { DeviceWrite(it.identifier, it.address, false) }
                assertTrue(session.write(writes).all { it.quality == "OK" })
                val updated = session.read(addresses)
                assertTrue(updated.all { it.quality == "OK" && it.value == false }, updated.toString())
                assertTrue(device.snapshot().values.all { it == false })
            } finally { session.close() }
        } finally { device.stop() }
    }

    @ParameterizedTest
    @ValueSource(strings = ["s7", "modbus-tcp", "modbus-rtu", "modbus-ascii", "opcua"])
    fun `服务端改值和真实客户端写入共享存储且只读点拒绝写入`(protocol: String) = runBlocking {
        val python = System.getenv("IOT_SIMULATOR_PYTHON")
        assumeTrue(python != null)
        val engine = DeviceSimulators.create(SimulatorRuntimeOptions(requireNotNull(python)))
        val points = when (protocol) {
            "s7" -> listOf(SimulationPoint("flag", "m0.0", false, dataType = "BOOL"),
                SimulationPoint("lamp", "q0.1", false, name = "红灯", description = "故障报警", dataType = "BOOL"),
                SimulationPoint("input", "I0.0", false, false, dataType = "BOOL"))
            "opcua" -> listOf(SimulationPoint("flag", "ns=2;s=Flag", false, dataType = "Boolean"),
                SimulationPoint("lamp", "ns=2;s=Lamp", false, dataType = "Boolean"),
                SimulationPoint("input", "ns=2;s=Input", false, false, dataType = "Boolean"))
            else -> listOf(SimulationPoint("flag", "coil:1:BOOL", false), SimulationPoint("lamp", "coil:2:BOOL", false),
                SimulationPoint("input", "coil:3:BOOL", false, false))
        }
        val config = engine.prepare(SimulationConfiguration(protocol, points))
        val device = engine.start(config)
        try {
            val session = DeviceClients.create().connect(DeviceConnection(device.connectionString, timeoutMillis = 15000))
            try {
                device.update(mapOf("flag" to true, "input" to true))
                val read = session.read(config.points.map { DeviceAddress(it.identifier, it.address) })
                assertTrue(read.all { it.quality == "OK" }, read.toString())
                assertEquals(true, read.first { it.key == "flag" }.value)
                val lamp = config.points[1]
                val written = session.write(listOf(DeviceWrite(lamp.identifier, lamp.address, true)))
                assertEquals("OK", written.single().quality, written.toString())
                assertEquals(true, device.snapshot()["lamp"])
                assertEquals(true, device.snapshot()["flag"])
                val input = config.points[2]
                val rejected = session.write(listOf(DeviceWrite(input.identifier, input.address, false)))
                assertNotEquals("OK", rejected.single().quality)
                assertEquals(true, device.snapshot()["input"])
            } finally { session.close() }
        } finally { device.stop() }
    }
}
