package site.addzero.biz.iot.connection

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotSame
import kotlin.test.assertSame
import site.addzero.iot.driver.DriverTransport
import site.addzero.iot.driver.OutboundFrame
import java.util.concurrent.atomic.AtomicInteger

class IotClientPoolTest {
    @Test
    fun `shares one client by connection binding under concurrency`() = runBlocking {
        val factory = ExampleClientFactory()
        val pool = IotClientPool(listOf(factory))
        val descriptor = descriptor(revision = "1")

        val clients = List(20) { async { pool.get(descriptor) } }.awaitAll()

        assertEquals(1, factory.created.get())
        clients.forEach { client -> assertSame(clients.first(), client) }
        pool.close()
        assertEquals(1, factory.closed.get())
    }

    @Test
    fun `replaces the shared client when configuration revision changes`() = runBlocking {
        val factory = ExampleClientFactory()
        val pool = IotClientPool(listOf(factory))

        val first = pool.get(descriptor(revision = "1"))
        val second = pool.get(descriptor(revision = "2"))

        assertNotSame(first, second)
        assertEquals(2, factory.created.get())
        assertEquals(1, factory.closed.get())
        pool.close()
    }

    @Test
    fun `invalidates a connection under the same binding lock`() = runBlocking {
        val factory = ExampleClientFactory()
        val pool = IotClientPool(listOf(factory))
        val descriptor = descriptor(revision = "1")
        val first = pool.get(descriptor)

        pool.invalidate(descriptor.bindingId)
        val second = pool.get(descriptor)

        assertNotSame(first, second)
        assertEquals(2, factory.created.get())
        assertEquals(1, factory.closed.get())
        pool.close()
    }

    private fun descriptor(revision: String) = IotConnectionDescriptor(
        bindingId = 10,
        revision = revision,
        transport = DriverTransport.MQTT,
        configuration = mapOf("endpoint" to "tcp://localhost:1883"),
    )
}

private class ExampleClientFactory : IotClientFactory {
    override val transport = DriverTransport.MQTT
    val created = AtomicInteger()
    val closed = AtomicInteger()

    override suspend fun connect(descriptor: IotConnectionDescriptor): IotClient {
        created.incrementAndGet()
        return ExampleClient(descriptor, closed)
    }
}

private class ExampleClient(
    override val descriptor: IotConnectionDescriptor,
    private val closed: AtomicInteger,
) : IotClient {
    override suspend fun send(frame: OutboundFrame) = Unit

    override fun close() {
        closed.incrementAndGet()
    }
}
