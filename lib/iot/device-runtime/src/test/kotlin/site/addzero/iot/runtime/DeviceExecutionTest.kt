package site.addzero.iot.runtime

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.*
import site.addzero.iot.model.ThingModels
import java.util.concurrent.TimeoutException

class DeviceExecutionTest {
    private val model = ThingModels.parse("""{
        "@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"设备",
        "properties":{"temperature":{"type":"number","minimum":0},"feedback":{"type":"boolean","readOnly":true}},
        "actions":{"heat":{}},"events":{"hot":{"data":{"type":"number"}}}
    }""")
    private fun configuration() = DeviceConfiguration("device-1", "config-1", model,
        connections = listOf(ConfiguredConnection("connection-1", DeviceConnection("test://device"))),
        properties = listOf(PropertyBinding("property-1", "temperature", "connection-1", "temperature", "temperature", 0.1),
            PropertyBinding("property-2", "feedback", "connection-1", "feedback")),
    )

    @Test
    fun `reads and writes share stable property identity and inverse scaling`() = runBlocking {
        val client = FakeClient()
        val connections = DeviceConnections(client)
        try {
            val execution = DeviceExecutions(DevicePlans.compile(configuration()), connections)
            val initial = execution.read(setOf("temperature")).single()
            assertEquals("property-1", initial.propertyId)
            assertEquals(22.0, initial.value)
            execution.write("temperature", 35)
            assertEquals(350L, client.session.values["temperature"])
            assertEquals(35.0, execution.read(setOf("temperature")).single().value)
            val second = DeviceExecutions(DevicePlans.compile(configuration().copy(deviceId = "device-2")), connections)
            second.read()
            assertEquals(1, client.opens)
        } finally { connections.close() }
        assertEquals(1, client.session.closes)
    }

    @Test
    fun `read applies quadratic calibration`() = runBlocking {
        val client = FakeClient()
        val connections = DeviceConnections(client)
        try {
            val config = configuration().copy(properties = listOf(
                PropertyBinding("property-1", "temperature", "connection-1", "temperature", quadratic = 0.005, scale = 1.0, offset = 0.0),
            ))
            val sample = DeviceExecutions(DevicePlans.compile(config), connections).read(setOf("temperature")).single()
            assertEquals(462.0, sample.value)
            assertEquals(220, sample.rawValue)
        } finally { connections.close() }
    }

    @Test
    fun `quadratic calibration rejects writable properties`() {
        val config = configuration().copy(properties = listOf(
            PropertyBinding("property-1", "temperature", "connection-1", "temperature", "temperature", quadratic = 0.005),
        ))
        assertThrows(IllegalArgumentException::class.java) { DevicePlans.compile(config) }
    }

    @Test
    fun `invalid writes and read only properties never reach driver`() = runBlocking {
        val client = FakeClient()
        val connections = DeviceConnections(client)
        try {
            val execution = DeviceExecutions(DevicePlans.compile(configuration()), connections)
            assertThrows(IllegalArgumentException::class.java) { runBlocking { execution.write("feedback", true) } }
            assertThrows(IllegalArgumentException::class.java) { runBlocking { execution.write("temperature", -1) } }
            assertEquals(0, client.opens)
            assertEquals(0, client.session.writes)
        } finally { connections.close() }
    }

    @Test
    fun `partial actions retain completed steps and do not pretend rollback`() = runBlocking {
        val client = FakeClient()
        val connections = DeviceConnections(client)
        try {
            val config = configuration().copy(actions = listOf(ActionBinding("heat", steps = listOf(
                ActionStep(ActionStepKind.WRITE, "temperature", 30),
                ActionStep(ActionStepKind.WAIT, "feedback", true, timeoutMillis = 100),
            ))))
            val result = DeviceExecutions(DevicePlans.compile(config), connections).invoke("heat")
            assertEquals("TIMED_OUT", result.state)
            assertEquals(listOf("SUCCEEDED", "TIMED_OUT"), result.steps.map { it.state })
            assertEquals(300L, client.session.values["temperature"])
            assertEquals(1, client.session.writes)
        } finally { connections.close() }
    }

    @Test
    fun `unknown writes are not retried`() = runBlocking {
        val client = FakeClient().also { it.session.failWrites = true }
        val connections = DeviceConnections(client)
        try {
            val config = configuration().copy(actions = listOf(ActionBinding("heat", steps = listOf(ActionStep(ActionStepKind.WRITE, "temperature", 30)))))
            assertEquals("UNKNOWN", DeviceExecutions(DevicePlans.compile(config), connections).invoke("heat").state)
            assertEquals(1, client.session.writes)
        } finally { connections.close() }
    }

    @Test
    fun `消息指令在反馈确认前仅标记已发布`() = runBlocking {
        val client = FakeClient().also { it.session.acknowledgement = WriteAcknowledgement.BROKER }
        val connections = DeviceConnections(client)
        try {
            val steps = listOf(ActionStep(ActionStepKind.WRITE, "temperature", 30))
            val published = configuration().copy(actions = listOf(ActionBinding("heat", steps = steps)))
            assertEquals("PUBLISHED", DeviceExecutions(DevicePlans.compile(published), connections).invoke("heat").state)
            val confirmed = published.copy(actions = listOf(ActionBinding("heat", steps = steps + ActionStep(ActionStepKind.WAIT, "temperature", 30))))
            assertEquals("SUCCEEDED", DeviceExecutions(DevicePlans.compile(confirmed), connections).invoke("heat").state)
        } finally { connections.close() }
    }

    @Test
    fun `bad sample quality preserves error without substituting zero`() = runBlocking {
        val client = FakeClient().also { it.session.badQuality = true }
        val connections = DeviceConnections(client)
        try {
            val sample = DeviceExecutions(DevicePlans.compile(configuration()), connections).read(setOf("temperature")).single()
            assertEquals("ACCESS_DENIED", sample.quality)
            assertNull(sample.value)
        } finally { connections.close() }
    }

    @Test
    fun `assembly rejects duplicate identity and invalid action bindings`() {
        val config = configuration()
        assertThrows(IllegalArgumentException::class.java) { DevicePlans.compile(config.copy(properties = config.properties + config.properties.first())) }
        assertThrows(IllegalArgumentException::class.java) { DevicePlans.compile(config.copy(actions = listOf(ActionBinding("heat")))) }
    }
}

private class FakeClient : DeviceClient {
    val session = FakeSession()
    var opens = 0
    override fun protocols() = emptyList<DeviceProtocol>()
    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) = Unit
    override suspend fun connect(connection: DeviceConnection): DeviceSession { opens++; return session }
}

private class FakeSession : DeviceSession {
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.WRITE)
    val values = mutableMapOf<String, Any>("temperature" to 220, "feedback" to false)
    var writes = 0
    var closes = 0
    var failWrites = false
    var badQuality = false
    var acknowledgement = WriteAcknowledgement.DEVICE
    override suspend fun read(addresses: List<DeviceAddress>) = addresses.map { DeviceReading(it.key, values[it.address], if (badQuality) "ACCESS_DENIED" else "OK") }
    override suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult> {
        writes++
        if (failWrites) throw TimeoutException("Unknown write result")
        return values.map { this.values[it.address] = it.value; DeviceWriteResult(it.key, "OK", acknowledgement = acknowledgement) }
    }
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult = error("Not supported")
    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> = emptyFlow()
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> = emptyFlow()
    override suspend fun close() { closes++ }
}
