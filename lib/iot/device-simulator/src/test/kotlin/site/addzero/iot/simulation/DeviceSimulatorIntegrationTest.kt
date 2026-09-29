package site.addzero.iot.simulation

import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.cancelAndJoin
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestFactory
import site.addzero.iot.polling.ReadConfiguration
import site.addzero.iot.polling.ReadPoint
import site.addzero.iot.reader.DeviceReaders
import site.addzero.iot.reader.DeviceClients
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceWrite
import java.net.URI
import java.net.ServerSocket

class DeviceSimulatorIntegrationTest {
    private val simulator get() = DeviceSimulators.create()

    @TestFactory
    fun `unified sessions write and read every configured protocol`(): List<DynamicTest> = DeviceSimulators.create().protocols().flatMap { p -> p.transports.map { p to it } }.map { (protocol, transport) ->
        DynamicTest.dynamicTest("write ${protocol.code}/$transport") {
            runBlocking {
                val device = simulator.start(SimulationConfiguration(protocol.code,
                    listOf(SimulationPoint("temperature", protocol.addressExample, protocol.valueExample)), transport = transport))
                try {
                    val client = DeviceClients.create()
                    val session = client.connect(DeviceConnection(device.connectionString, timeoutMillis = 15000))
                    try {
                        val updated: Number = if (protocol.code == "opcua") 61.5 else 61
                        val writeAddress = simulator.prepare(SimulationConfiguration(protocol.code,
                            listOf(SimulationPoint("temperature", protocol.addressExample, protocol.valueExample)), transport = transport)).points.single().writeAddress ?: protocol.addressExample
                        val written = session.write(listOf(DeviceWrite("temperature", writeAddress, updated))).single()
                        assertEquals("OK", written.quality, written.error)
                        val value = session.read(listOf(DeviceAddress("temperature", protocol.addressExample))).single()
                        assertEquals("OK", value.quality, value.error)
                        assertEquals(updated.toDouble(), (value.value as Number).toDouble())
                    } finally {
                        session.close()
                        session.close()
                    }
                } finally { device.stop() }
            }
        }
    }

    @Test
    fun `simulator covers every installed collection protocol`() {
        val supplied = DeviceSimulators.create().protocols().map { it.code }.toSet()
        assertEquals(DeviceReaders.create().protocols().map { it.code }.toSet(), supplied)
    }

    @TestFactory
    fun `real protocol reads initial and updated values`(): List<DynamicTest> = DeviceSimulators.create().protocols().flatMap { p -> p.transports.map { p to it } }.map { (protocol, transport) ->
        DynamicTest.dynamicTest("${protocol.code}/$transport") {
            runBlocking {
                val reader = DeviceReaders.create()
                val device = simulator.start(SimulationConfiguration(protocol.code,
                    listOf(SimulationPoint("temperature", protocol.addressExample, protocol.valueExample)), transport = transport))
                val endpoint = URI(device.connectionString.substringAfter(':'))
                try {
                    assertTrue(device.isRunning)
                    val config = ReadConfiguration(device.connectionString, listOf(ReadPoint("temperature", protocol.addressExample)), timeoutMillis = 15000)
                    val initial = reader.read(config).single()
                    assertEquals("OK", initial.quality, initial.error)
                    assertEquals((protocol.valueExample as Number).toDouble(), (initial.rawValue as Number).toDouble())
                    val updated: Number = if (protocol.code == "opcua") 43.25 else 4321
                    device.update(mapOf("temperature" to updated))
                    assertEquals(updated.toDouble(), (reader.read(config).single().rawValue as Number).toDouble())
                    assertThrows(IllegalArgumentException::class.java) { runBlocking { device.update(mapOf("unknown" to 0)) } }
                    assertEquals(updated.toDouble(), (reader.read(config).single().rawValue as Number).toDouble())
                } finally {
                    device.stop()
                    device.stop()
                }
                assertFalse(device.isRunning)
                if (transport == "serial") assertFalse(java.nio.file.Files.exists(java.nio.file.Path.of(endpoint.path)))
                else ServerSocket(endpoint.port).use { assertTrue(it.isBound) }
            }
        }
    }

    @Test
    fun `port conflicts fail without disturbing the running simulator`() = runBlocking {
        val config = SimulationConfiguration("modbus-tcp", listOf(SimulationPoint("value", "holding-register:1:INT", 7)))
        val first = simulator.start(config)
        try {
            val port = URI(first.connectionString.substringAfter(':')).port
            assertThrows(Exception::class.java) { runBlocking { simulator.start(config.copy(port = port)) } }
            assertTrue(first.isRunning)
            val read = DeviceReaders.create().read(ReadConfiguration(first.connectionString, listOf(ReadPoint("value", "holding-register:1:INT"))))
            assertEquals(7, (read.single().value as Number).toInt())
        } finally {
            first.stop()
        }
    }

    @Test
    fun `invalid multi point update leaves previous values intact`() = runBlocking {
        val points = listOf(SimulationPoint("a", "holding-register:1:INT", 10), SimulationPoint("b", "holding-register:2:INT", 20))
        val device = simulator.start(SimulationConfiguration("modbus-ascii", points))
        try {
            assertThrows(IllegalArgumentException::class.java) { runBlocking { device.update(mapOf("a" to 99, "b" to 100000)) } }
            val readings = DeviceReaders.create().read(ReadConfiguration(device.connectionString, points.map { ReadPoint(it.identifier, it.address) }))
            assertEquals(listOf(10, 20), readings.map { (it.value as Number).toInt() })
        } finally { device.stop() }
    }

    @Test
    fun `cancelled startup leaves no worker or listening socket`() = runBlocking {
        val baseline = ProcessHandle.current().children().use { children -> children.map { it.pid() }.toList().toSet() }
        val port = ServerSocket(0).use { it.localPort }
        val pending = launch {
            val device = simulator.start(SimulationConfiguration("opcua", listOf(SimulationPoint("a", "ns=2;s=A", 10)), port = port))
            device.stop()
        }
        delay(100)
        pending.cancelAndJoin()
        val remaining = ProcessHandle.current().children().use { children -> children.map { it.pid() }.toList().toSet() } - baseline
        assertTrue(remaining.isEmpty(), "Simulator workers must not survive cancelled startup: $remaining")
        ServerSocket(port).use { assertTrue(it.isBound) }
    }
}
