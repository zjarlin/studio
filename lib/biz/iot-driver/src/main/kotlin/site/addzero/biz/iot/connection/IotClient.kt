package site.addzero.biz.iot.connection

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.koin.core.annotation.Single
import site.addzero.iot.driver.DriverTransport
import site.addzero.iot.driver.OutboundFrame
import site.addzero.platform.plugin.Plugin
import java.util.concurrent.ConcurrentHashMap

data class IotConnectionDescriptor(
    val bindingId: Long,
    val revision: String,
    val transport: DriverTransport,
    val configuration: Map<String, Any?>,
)

interface IotClient : AutoCloseable {
    val descriptor: IotConnectionDescriptor

    suspend fun send(frame: OutboundFrame)
}

interface IotClientFactory : Plugin {
    val transport: DriverTransport

    suspend fun connect(descriptor: IotConnectionDescriptor): IotClient
}

@Single
class IotClientPool(
    factories: List<IotClientFactory>,
) : AutoCloseable {
    private val factories = factories.filter(IotClientFactory::enabled)
        .also(::requireUniqueTransports)
        .associateBy(IotClientFactory::transport)
    private val clients = ConcurrentHashMap<Long, ClientEntry>()
    private val connectionLocks = ConcurrentHashMap<Long, Mutex>()

    suspend fun get(descriptor: IotConnectionDescriptor): IotClient {
        val lock = connectionLocks.computeIfAbsent(descriptor.bindingId) { Mutex() }
        return lock.withLock {
            clients[descriptor.bindingId]?.matching(descriptor)?.let { client -> return@withLock client }
            val factory = factories[descriptor.transport]
                ?: throw IllegalArgumentException("没有可用的 ${descriptor.transport} Client 实现")
            val client = factory.connect(descriptor)
            val previous = clients.put(descriptor.bindingId, ClientEntry(descriptor.revision, client))
            previous?.client?.close()
            client
        }
    }

    suspend fun invalidate(bindingId: Long) {
        val lock = connectionLocks.computeIfAbsent(bindingId) { Mutex() }
        lock.withLock {
            clients.remove(bindingId)?.client?.close()
        }
    }

    override fun close() {
        clients.values.forEach { entry -> entry.client.close() }
        clients.clear()
        connectionLocks.clear()
    }
}

private data class ClientEntry(
    val revision: String,
    val client: IotClient,
) {
    fun matching(descriptor: IotConnectionDescriptor): IotClient? =
        client.takeIf { revision == descriptor.revision && it.descriptor.transport == descriptor.transport }
}

private fun requireUniqueTransports(factories: List<IotClientFactory>) {
    val duplicates = factories.groupingBy(IotClientFactory::transport)
        .eachCount()
        .filterValues { count -> count > 1 }
        .keys
    require(duplicates.isEmpty()) { "同一传输类型存在多个 Client 实现: ${duplicates.joinToString()}" }
}
