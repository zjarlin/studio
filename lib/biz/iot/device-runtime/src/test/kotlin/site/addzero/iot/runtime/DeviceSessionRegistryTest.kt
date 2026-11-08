package site.addzero.iot.runtime

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotSame
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test
import site.addzero.iot.device.*
import site.addzero.iot.model.ThingModels
import java.util.concurrent.TimeoutException

class DeviceSessionRegistryTest {
    private val connection = DeviceConnection("test://device")

    @Test
    fun `采集与试读租约共享同一条会话并各自关闭`() = runBlocking {
        val client = CountingClient()
        val registry = DeviceSessionRegistry(client)
        val collection = registry.lease()
        val preview = registry.lease()
        val extra = registry.lease()

        val collected = collection.session(connection)
        assertSame(collected, preview.session(connection))
        assertEquals(1, client.opens)

        preview.close()
        assertEquals(0, client.closes, "关闭试读租约不能中断仍在采集的会话")
        assertSame(collected, extra.session(connection))
        assertEquals(1, client.opens)

        collection.close()
        assertEquals(0, client.closes)
        extra.close()
        assertEquals(1, client.closes, "最后一个租约关闭才释放会话")
    }

    @Test
    fun `失效的共享会话立即退出登记表由下一个租约重建`() = runBlocking {
        val client = CountingClient()
        val registry = DeviceSessionRegistry(client)
        val collection = registry.lease()
        val first = collection.session(connection)

        collection.invalidate(connection)
        assertEquals(1, client.closes, "无人持有后失效会话立即关闭")
        collection.close()

        val next = registry.lease()
        try {
            val second = next.session(connection)
            assertNotSame(first, second)
            assertEquals(2, client.opens)
        } finally { next.close() }
    }

    @Test
    fun `其它租约仍持有时失效只退出登记表不打断正在进行的读写`() = runBlocking {
        val client = CountingClient()
        val registry = DeviceSessionRegistry(client)
        val collection = registry.lease()
        val preview = registry.lease()
        val shared = collection.session(connection)
        assertSame(shared, preview.session(connection))

        collection.invalidate(connection)
        assertEquals(0, client.closes, "试读仍在使用会话，不能立即关闭")

        val replacement = registry.lease()
        try {
            assertNotSame(shared, replacement.session(connection))
        } finally { replacement.close() }
        assertEquals(2, client.opens)
        assertEquals(1, client.closes, "新租约关闭只释放自己新建的会话")

        preview.close()
        assertEquals(2, client.closes, "旧会话由最后一个持有者在释放时关闭")
        collection.close()
    }

    @Test
    fun `读取失败的会话不会让后续租约继续使用`() = runBlocking {
        val client = CountingClient()
        val registry = DeviceSessionRegistry(client)
        val lease = registry.lease()
        try {
            val execution = DeviceExecutions(DevicePlans.compile(configuration()), lease)
            client.failReads = true
            assertEquals("CONNECTION_ERROR", execution.read(setOf("temperature")).single().quality)
            assertEquals(1, client.closes)

            client.failReads = false
            assertEquals("OK", execution.read(setOf("temperature")).single().quality)
            assertEquals(2, client.opens)
        } finally { lease.close() }
    }

    @Test
    fun `同一租约内慢连接不阻塞其它连接的读取`() = runBlocking<Unit> {
        val client = SlowClient()
        val lease = DeviceSessionRegistry(client).lease()
        try {
            val slow = async { lease.session(DeviceConnection("slow://device")) }
            while (!client.blocked) kotlinx.coroutines.yield()
            // 另一条连接必须能在慢连接握手完成前建连并读取。
            client.release.complete(Unit)
            val fast = lease.session(DeviceConnection("fast://device"))
            assertEquals("fast", fast.read(listOf(DeviceAddress("k", "x"))).single().value)
            slow.await()
        } finally { lease.close() }
    }

    private fun configuration() = DeviceConfiguration("device-1", "config-1", MODELS,
        connections = listOf(ConfiguredConnection("connection-1", connection)),
        properties = listOf(PropertyBinding("property-1", "temperature", "connection-1", "temperature")),
    )

    private companion object {
        val MODELS = ThingModels.parse("""{
            "@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"设备",
            "properties":{"temperature":{"type":"number"}}
        }""")
    }
}

private class SlowClient : DeviceClient {
    val release = CompletableDeferred<Unit>()
    @Volatile var blocked = false
    override fun protocols() = emptyList<DeviceProtocol>()
    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) = Unit
    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        if (connection.connectionString.startsWith("slow:")) {
            blocked = true
            release.await()
            return CountingSessionBase()
        }
        return object : CountingSessionBase() {
            override suspend fun read(addresses: List<DeviceAddress>) = addresses.map { DeviceReading(it.key, "fast", "OK") }
        }
    }
}

private open class CountingSessionBase : DeviceSession {
    override val capabilities = setOf(DeviceOperation.READ, DeviceOperation.WRITE)
    override suspend fun read(addresses: List<DeviceAddress>) = addresses.map { DeviceReading(it.key, 1, "OK") }
    override suspend fun write(values: List<DeviceWrite>) = values.map { DeviceWriteResult(it.key, "OK") }
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult = error("Not supported")
    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> = emptyFlow()
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> = emptyFlow()
    override suspend fun close() = Unit
}

private class CountingClient : DeviceClient {
    var opens = 0
    var closes = 0
    var failReads = false
    override fun protocols() = emptyList<DeviceProtocol>()
    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) = Unit
    override suspend fun connect(connection: DeviceConnection): DeviceSession {
        opens++
        return CountingSession(this)
    }
}

private class CountingSession(private val client: CountingClient) : CountingSessionBase() {
    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> {
        if (client.failReads) throw TimeoutException("COTP timeout")
        return addresses.map { DeviceReading(it.key, 1, "OK") }
    }
    override suspend fun close() { client.closes++ }
}
