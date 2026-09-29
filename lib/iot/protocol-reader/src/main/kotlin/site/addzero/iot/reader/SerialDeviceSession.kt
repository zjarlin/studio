package site.addzero.iot.reader

import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import site.addzero.iot.device.*
import java.net.URI
import java.nio.file.Path
import java.util.concurrent.ConcurrentHashMap

/** 串口总线单主站：整个请求独占端口，结束即交还 SDK，采集和控制不会重复持有句柄。 */
internal class SerialDeviceSession private constructor(
    private val port: String,
    private val bus: SerialBus,
    override val capabilities: Set<DeviceOperation>,
    private val connect: suspend () -> DeviceSession,
) : DeviceSession {
    private var closed = false

    private suspend fun <T> exchange(action: suspend (DeviceSession) -> T): T = bus.mutex.withLock {
        check(!closed) { "串口会话已关闭" }
        val session = connect()
        try { action(session) } finally { withContext(NonCancellable) { session.close() } }
    }

    override suspend fun read(addresses: List<DeviceAddress>) = exchange { it.read(addresses) }
    override suspend fun write(values: List<DeviceWrite>) = exchange { it.write(values) }
    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("串口驱动不支持原生方法")
    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("串口驱动不支持原生事件")

    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> = flow {
        require(intervalMillis in 100..86_400_000) { "观察周期不合法" }
        var previous = emptyMap<String, DeviceReading>()
        var initial = true
        while (currentCoroutineContext().isActive) {
            val readings = read(addresses)
            readings.filter { previous[it.key]?.let { old -> old.value == it.value && old.quality == it.quality } != true }
                .forEach { emit(DeviceObservation(it.key, it.value, it.quality, ObservationSource.POLLING, it.sourceTimeMillis, initial)) }
            previous = readings.associateBy { it.key }
            initial = false
            delay(intervalMillis)
        }
    }

    override suspend fun close() = withContext(NonCancellable) {
        bus.mutex.withLock {
            if (!closed) {
                closed = true
                release(port, bus)
            }
        }
    }

    companion object {
        private val buses = ConcurrentHashMap<String, SerialBus>()
        suspend fun open(configuration: DeviceConnection, connect: suspend () -> DeviceSession): DeviceSession {
            val path = Path.of(URI(configuration.connectionString.substringAfter(':')).path)
            val port = runCatching { path.toRealPath().toString() }.getOrElse { path.toAbsolutePath().normalize().toString() }
            val bus = buses.compute(port) { _, current -> (current ?: SerialBus()).also { it.references++ } }!!
            try {
                val capabilities = bus.mutex.withLock {
                    val session = connect()
                    try { session.capabilities } finally { withContext(NonCancellable) { session.close() } }
                }
                return SerialDeviceSession(port, bus, capabilities, connect)
            } catch (error: Throwable) {
                release(port, bus)
                throw error
            }
        }
        private fun release(port: String, bus: SerialBus) {
            buses.computeIfPresent(port) { _, current ->
                check(current === bus)
                current.references--
                current.takeIf { it.references > 0 }
            }
        }
    }
}

private class SerialBus(val mutex: Mutex = Mutex(), var references: Int = 0)
