package site.addzero.iot.runtime

import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.DeviceSession

/** Shared by executions using the same host. Equal connection settings share one session. */
class DeviceConnections(private val client: DeviceClient) {
    private val mutex = Mutex()
    private val sessions = mutableMapOf<DeviceConnection, DeviceSession>()
    private var closed = false

    suspend fun session(configuration: DeviceConnection): DeviceSession = mutex.withLock {
        check(!closed) { "连接管理器已关闭" }
        sessions[configuration] ?: client.connect(configuration).also { sessions[configuration] = it }
    }

    suspend fun invalidate(configuration: DeviceConnection) = withContext(NonCancellable) {
        mutex.withLock { sessions.remove(configuration)?.close() }
        Unit
    }

    /** Call after cancelling executions removed by reconfiguration; shared live sessions are retained. */
    suspend fun retain(configurations: Set<DeviceConnection>) = withContext(NonCancellable) {
        mutex.withLock {
            (sessions.keys - configurations).forEach { key -> runCatching { sessions.remove(key)?.close() } }
        }
    }

    suspend fun close() = withContext(NonCancellable) {
        mutex.withLock {
            closed = true
            val pending = sessions.values.toList()
            sessions.clear()
            pending.forEach { runCatching { it.close() } }
        }
    }
}
