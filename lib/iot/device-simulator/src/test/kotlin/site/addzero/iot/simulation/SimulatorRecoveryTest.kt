package site.addzero.iot.simulation

import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.model.ThingModels
import site.addzero.iot.reader.DeviceClients
import site.addzero.iot.runtime.*
import java.net.URI

class SimulatorRecoveryTest {
    @ParameterizedTest
    @ValueSource(strings = ["s7", "modbus-tcp", "modbus-rtu", "modbus-ascii", "opcua"])
    fun `同端口重启后共享采集会话恢复且坏质量不产生假零`(code: String) = runBlocking {
        val python = System.getenv("IOT_SIMULATOR_PYTHON")
        assumeTrue(python != null)
        val engine = DeviceSimulators.create(SimulatorRuntimeOptions(requireNotNull(python)))
        val protocol = engine.protocols().first { it.code == code }
        val config = SimulationConfiguration(code, listOf(SimulationPoint("value", protocol.addressExample, protocol.valueExample)))
        val first = engine.start(config)
        var restarted: SimulatedDevice? = null
        val connections = DeviceConnections(DeviceClients.create())
        try {
            val port = URI(first.connectionString.substringAfter(':')).port
            val model = ThingModels.parse("""{
                "@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"恢复测试",
                "properties":{"value":{"type":"number"}}
            }""")
            val configuration = DeviceConfiguration("device", "revision", model,
                connections = listOf(ConfiguredConnection("connection", DeviceConnection(first.connectionString, timeoutMillis = 3000))),
                properties = listOf(PropertyBinding("property", "value", "connection", protocol.addressExample)))
            val execution = DeviceExecutions(DevicePlans.compile(configuration), connections)
            assertEquals("OK", execution.read().single().quality)
            first.stop()
            val bad = execution.read().single()
            assertNotEquals("OK", bad.quality)
            assertNull(bad.value)
            restarted = engine.start(config.copy(port = port))
            withTimeout(15000) {
                var sample = execution.read().single()
                while (sample.quality != "OK") {
                    delay(200)
                    sample = execution.read().single()
                }
                assertEquals((protocol.valueExample as Number).toDouble(), (sample.value as Number).toDouble())
            }
        } finally {
            connections.close()
            restarted?.stop()
            first.stop()
        }
    }
}
