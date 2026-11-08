package site.addzero.iot.runtime

import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.koin.core.annotation.Single
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.DeviceSession

/**
 * 进程级设备会话登记表。相同连接设置的租约共享同一条已打开的会话。
 *
 * 为什么需要共享：部分现场设备（天津 3B60 的 Kinco HMI）只允许一条 S7 会话。采集占住会话后，
 * 试读、写操作或画面动作再从零建一条会话必然 COTP 超时。采集、试读/写与 SCADA 网关必须持有
 * 同一份会话，也就是让「试读」复用正在运行的采集通道。
 *
 * 会话按引用计数释放：任一租约关闭只减自己的引用，最后一个引用释放时才真正关闭会话。
 * [DeviceConnections.invalidate] 会把会话移出登记表，之后的新租约重新建连；已持有它的其它租约
 * 不会被中途打断，而是各自释放时自然关闭。
 */
@Single
class DeviceSessionRegistry(private val client: DeviceClient) {
    private val mutex = Mutex()
    private val live = mutableMapOf<DeviceConnection, Entry>()
    /** 同一连接只允许一个建连过程，慢设备不会卡住其它连接。 */
    private val locks = mutableMapOf<DeviceConnection, Mutex>()

    internal class Entry(val configuration: DeviceConnection, val session: DeviceSession) {
        val holders: MutableSet<Any> = mutableSetOf()
        var retired = false
        var closed = false
    }

    /** 与共享会话使用同一个客户端，宿主无需再注入第二份协议目录。 */
    fun protocols() = client.protocols()

    /** 新建一次租约；租约间共享会话，各自关闭只释放自己的引用。 */
    fun lease(): DeviceConnections = DeviceConnections(this)

    private fun lock(configuration: DeviceConnection): Mutex = synchronized(locks) {
        locks.getOrPut(configuration) { Mutex() }
    }

    internal suspend fun acquire(holder: Any, configuration: DeviceConnection): Entry = lock(configuration).withLock {
        val reusable = mutex.withLock { live[configuration]?.takeIf { !it.retired && !it.closed } }
        val entry = reusable ?: Entry(configuration, client.connect(configuration)).also { created ->
            mutex.withLock { live[configuration] = created }
        }
        mutex.withLock { entry.holders += holder }
        entry
    }

    internal suspend fun release(entry: Entry, holder: Any) = withContext(NonCancellable) {
        val last = mutex.withLock {
            entry.holders -= holder
            entry.holders.isEmpty()
        }
        if (last) close(entry)
    }

    internal suspend fun invalidate(entry: Entry, holder: Any) = withContext(NonCancellable) {
        val last = mutex.withLock {
            entry.retired = true
            entry.holders -= holder
            if (live[entry.configuration] === entry) live.remove(entry.configuration)
            entry.holders.isEmpty()
        }
        if (last) close(entry)
    }

    private suspend fun close(entry: Entry) = withContext(NonCancellable) {
        val shouldClose = mutex.withLock {
            if (entry.closed) false else {
                entry.closed = true
                if (live[entry.configuration] === entry) live.remove(entry.configuration)
                true
            }
        }
        if (shouldClose) runCatching { entry.session.close() }
    }
}

/**
 * 一次运行期持有的连接租约。
 *
 * `DeviceConnections(client)` 创建的租约独享一份登记表，行为与历史实现一致；宿主用
 * [DeviceSessionRegistry.lease] 创建共享租约，让采集、试读/写和画面动作复用同一会话。
 */
class DeviceConnections internal constructor(private val registry: DeviceSessionRegistry) {
    constructor(client: DeviceClient) : this(DeviceSessionRegistry(client))

    private val mutex = Mutex()
    private val held = linkedMapOf<DeviceConnection, DeviceSessionRegistry.Entry>()
    /** 同一租约内按连接串行建连，慢设备不会阻塞同一租约里的其它连接。 */
    private val locks = mutableMapOf<DeviceConnection, Mutex>()
    private var closed = false

    private fun lock(configuration: DeviceConnection): Mutex = synchronized(locks) {
        locks.getOrPut(configuration) { Mutex() }
    }

    /**
     * 取（必要时建立）本租约持有的会话。
     *
     * 不能持有租约锁去建连：采集租约覆盖多台设备，一条慢连接会让所有设备一起停摆。
     */
    suspend fun session(configuration: DeviceConnection): DeviceSession {
        val current = mutex.withLock {
            check(!closed) { "连接管理器已关闭" }
            held[configuration]
        }
        if (current != null && !current.retired && !current.closed) return current.session

        return lock(configuration).withLock {
            val stale = mutex.withLock {
                check(!closed) { "连接管理器已关闭" }
                val entry = held[configuration]
                if (entry != null && (entry.retired || entry.closed)) {
                    held.remove(configuration)
                    entry
                } else null
            }
            // 会话被其它租约判定失效后，本租约也必须重新建连，不能继续用退役连接。
            if (stale != null) registry.release(stale, this)
            mutex.withLock { held[configuration] }?.let { return@withLock it.session }

            val fresh = registry.acquire(this, configuration)
            val existing = mutex.withLock { if (closed) null else held.putIfAbsent(configuration, fresh) }
            if (closed) {
                // 建连期间租约已被关闭：立即归还引用，不留悬挂会话。
                registry.release(fresh, this)
                error("连接管理器已关闭")
            }
            if (existing != null) {
                // 登记表按连接共享且租约内按连接分锁，正常不会走到这里；
                // 若真拿到另一条引用，归还本次多取的引用以免泄漏。
                if (existing !== fresh) registry.release(fresh, this)
                existing.session
            } else fresh.session
        }
    }

    suspend fun invalidate(configuration: DeviceConnection) {
        val entry = mutex.withLock { held.remove(configuration) } ?: return
        registry.invalidate(entry, this)
    }

    /** Call after cancelling executions removed by reconfiguration; shared live sessions are retained. */
    suspend fun retain(configurations: Set<DeviceConnection>) {
        val stale = mutex.withLock { held.keys.filter { it !in configurations }.mapNotNull { held.remove(it) } }
        stale.forEach { registry.release(it, this) }
    }

    suspend fun close() = withContext(NonCancellable) {
        val self = this@DeviceConnections
        val pending = mutex.withLock {
            if (closed) return@withLock emptyList()
            closed = true
            val snapshot = held.values.toList()
            held.clear()
            snapshot
        }
        pending.forEach { registry.release(it, self) }
    }
}
