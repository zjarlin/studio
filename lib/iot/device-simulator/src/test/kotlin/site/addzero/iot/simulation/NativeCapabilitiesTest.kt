package site.addzero.iot.simulation

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.flow.launchIn
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import site.addzero.iot.device.*
import site.addzero.iot.reader.DeviceClients

class NativeCapabilitiesTest {
    private val executable = System.getenv("IOT_SIMULATOR_PYTHON")

    @Test
    fun `closing a session completes active observations`() = runBlocking {
        withDevice { _, session ->
            coroutineScope {
                val ready = CompletableDeferred<Unit>()
                val observer = session.observe(listOf(DeviceAddress("temperature", "ns=2;s=Temperature")), 100)
                    .onEach { ready.complete(Unit) }.launchIn(this)
                withTimeout(10000) { ready.await() }
                session.close()
                withTimeout(15000) { observer.join() }
                assertFalse(observer.isCancelled)
            }
        }
    }

    @Test
    fun `JSON integral numbers update floating nodes without changing their UA type`() = runBlocking {
        withDevice { device, session ->
            device.update(mapOf("temperature" to 14))
            val result = session.read(listOf(DeviceAddress("temperature", "ns=2;s=Temperature"))).single()
            assertEquals("OK", result.quality)
            assertEquals(14.0, (result.value as Number).toDouble())
        }
    }

    @Test
    fun `native method changes a property and returns declared outputs`() = runBlocking {
        withDevice { device, session ->
            val result = session.invoke(DeviceInvocation("ns=2;s=Machine", "ns=2;s=Reset"))
            assertEquals("OK", result.quality)
            assertEquals(42, (result.outputs.single() as Number).toInt())
            val value = session.read(listOf(DeviceAddress("temperature", "ns=2;s=Temperature"))).single()
            assertEquals(27.0, (value.value as Number).toDouble())
        }
    }

    @Test
    fun `native data changes expose initial baseline and release on cancellation`() = runBlocking {
        withDevice { device, session ->
            coroutineScope {
                val initialized = CompletableDeferred<Unit>()
                val observed = async {
                    withTimeout(15000) {
                        session.observe(listOf(DeviceAddress("temperature", "ns=2;s=Temperature")), 100)
                            .onEach { if (it.initial) initialized.complete(Unit) }.take(2).toList()
                    }
                }
                withTimeout(10000) { initialized.await() }
                device.update(mapOf("temperature" to 38.0))
                val values = observed.await()
                assertTrue(values.first().initial)
                assertFalse(values.last().initial)
                assertTrue(values.all { it.source == ObservationSource.NATIVE_CHANGE })
                assertEquals(38.0, (values.last().value as Number).toDouble())
            }
        }
    }

    @Test
    fun `native server event reaches event subscription`() = runBlocking {
        withDevice { device, session ->
            coroutineScope {
                val observed = async { withTimeout(15000) { session.events(DeviceEventSubscription("i=2253")).first() } }
                val emitter = launch {
                    while (isActive) {
                        delay(250)
                        device.emit("alarm", mapOf("Message" to "test alarm", "Severity" to 500))
                    }
                }
                try {
                    val event = observed.await()
                    assertEquals(ObservationSource.NATIVE_EVENT, event.source)
                    val fields = event.value as Map<*, *>
                    assertTrue(fields["Message"].toString().contains("test alarm"))
                    assertEquals(500L, (fields["Severity"] as Number).toLong())
                } finally { emitter.cancelAndJoin() }
            }
        }
    }

    private suspend fun withDevice(block: suspend (SimulatedDevice, DeviceSession) -> Unit) {
        assumeTrue(executable != null, "Set IOT_SIMULATOR_PYTHON to run native OPC UA tests")
        val simulator = DeviceSimulators.create(SimulatorRuntimeOptions(requireNotNull(executable)))
        val device = simulator.start(SimulationConfiguration("opcua",
            listOf(SimulationPoint("temperature", "ns=2;s=Temperature", 20.0)),
            actions = listOf(SimulationAction("reset", "ns=2;s=Machine", "ns=2;s=Reset", outputValues = listOf(42), updates = mapOf("temperature" to 27.0))),
            events = listOf(SimulationEvent("alarm")),
        ))
        try {
            val session = DeviceClients.create().connect(DeviceConnection(device.connectionString, timeoutMillis = 15000))
            try { block(device, session) } finally { session.close() }
        } finally { device.stop() }
    }
}
