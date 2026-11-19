package site.addzero.biz.iot.assembly

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.runtime.DeviceConnections
import site.addzero.iot.runtime.DeviceSessionRegistry
import site.addzero.iot.runtime.DeviceCollectionRuntime
import site.addzero.iot.runtime.DeviceExecutions
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.persistence.DatabaseLock
import java.time.Instant

/** 数据库锁选出采集执行者；配置修订阻止过期采样写入。 */
@Single
class AssemblyRuntime(
    private val reader: AssemblyReader,
    private val store: TelemetryStore,
    private val sessions: DeviceSessionRegistry,
    private val context: CallContextProvider,
    private val lock: DatabaseLock,
) : DeviceCollectionRuntime {
    private val permits = Semaphore(8)
    private val logger = LoggerFactory.getLogger(javaClass)
    private data class Running(val revision: String, val view: AssemblyView, val job: Job, val connections: Set<DeviceConnection>)

    override suspend fun run() = withContext(Dispatchers.IO) {
        lock.tryExecute("iot.assembly.runtime") {
            val connections = sessions.lease()
            try {
                supervisorScope {
                    val jobs = mutableMapOf<String, Running>()
                    while (isActive) {
                        val active = store.active()
                        val wanted = active.associate { it.nodeId.toString() to it.revision }
                        jobs.keys.toList().filter { jobs.getValue(it).revision != wanted[it] || !jobs.getValue(it).job.isActive }.forEach {
                            jobs.remove(it)?.let { running ->
                                // 先落盘压缩缓冲里残留的尾部样本，再取消任务；改版也不能丢最后一段历史。
                                runCatching { store.flushHistory(running.view) }
                                    .onFailure { error -> logger.warn("停止采集时提交压缩缓冲失败，设备 {}", running.view.owner.id, error) }
                                running.job.cancelAndJoin()
                            }
                        }
                        active.filter { it.nodeId.toString() !in jobs }.forEach { asset ->
                            val view = reader.runtimeView(asset)
                            val job = launch {
                                context.withCallContext(null, asset.tenantId) {
                                    try { collect(view, connections) }
                                    catch (error: CancellationException) { throw error }
                                    catch (error: Exception) { logger.error("设备装配采集失败，设备 {}，错误类型 {}", asset.owner.id, error.javaClass.simpleName) }
                                }
                            }
                            val settings = view.configuration.connections.filter { it.enabled }.map { DeviceConnection(it.connectionString, it.driverId, it.timeoutMillis) }.toSet()
                            jobs[asset.nodeId.toString()] = Running(asset.revision, view, job, settings)
                        }
                        connections.retain(jobs.values.flatMap { it.connections }.toSet())
                        delay(1000)
                    }
                }
            } finally { connections.close() }
        }
        Unit
    }

    private suspend fun collect(view: AssemblyView, connections: DeviceConnections) {
        try {
            collectTasks(view, connections)
        } finally {
            // 取消中的协程不能启动新的数据库事务，必须在 NonCancellable 里做最终落盘。
            withContext(NonCancellable) {
                runCatching { store.flushHistory(view) }
                    .onFailure { logger.warn("采集结束时提交压缩缓冲失败，设备 {}", view.owner.id, it) }
            }
        }
    }

    private suspend fun collectTasks(view: AssemblyView, connections: DeviceConnections): Unit = supervisorScope {
        val execution = DeviceExecutions(reader.plan(view), connections)
        view.configuration.events.forEach { binding ->
            launch {
                while (isActive) {
                    try { execution.events(binding.key).collect { store.event(view, it) } }
                    catch (error: CancellationException) { throw error }
                    catch (error: Exception) { logger.warn("设备事件订阅中断，事件 {}，错误类型 {}", binding.key, error.javaClass.simpleName) }
                    delay(5000)
                }
            }
        }
        val checkpoints = store.checkpoints(view)
        view.configuration.connections.filter { it.enabled }.forEach { target ->
            val keys = view.configuration.properties.filter { it.connectionId == target.id && it.readAddress != null }.map { it.key }.toSet()
            if (keys.isEmpty()) return@forEach
            launch {
                val descriptor = sessions.protocols().firstOrNull { it.driverId == target.driverId }
                if (descriptor?.subscriptionBased == true) {
                    collectMessages(view, execution, requireNotNull(target.id))
                    return@launch
                }
                var next = checkpoints[target.id]?.nextPollAt ?: Instant.now()
                var failures = checkpoints[target.id]?.failures ?: 0
                while (isActive) {
                    delay((next.toEpochMilli() - System.currentTimeMillis()).coerceAtLeast(0))
                    try {
                        val samples = permits.withPermit { execution.read(keys) }
                        // 部分成功按「本轮成功」处理：现场网关会稳定地丢某一块（短连接、单客户端槽位），
                        // 若把坏块当成整轮失败，指数退避会让正常点位也一起变慢，最后越退越糟。
                        // 只有「一个点都没读到」才累计失败并退避。
                        val healthy = samples.count { it.quality == "OK" }
                        failures = if (healthy > 0) 0 else (failures + 1).coerceAtMost(20)
                        val interval = if (failures == 0) target.intervalMillis else maxOf(target.intervalMillis, minOf(60_000, 1000L shl failures.coerceAtMost(6)))
                        next = Instant.now().plusMillis(interval)
                        store.append(view, requireNotNull(target.id), samples, next, failures)
                    } catch (error: CancellationException) { throw error }
                    catch (error: Exception) {
                        logger.error("设备采集保存失败，错误类型 {}", error.javaClass.simpleName)
                        next = Instant.now().plusSeconds(5)
                    }
                }
            }
        }
        awaitCancellation()
    }

    private suspend fun collectMessages(view: AssemblyView, execution: DeviceExecutions, connectionId: String) {
        var failures = 0
        val qualities = view.configuration.properties.filter { it.connectionId == connectionId && it.readAddress != null }
            .associate { it.key to "NO_DATA" }.toMutableMap()
        while (currentCoroutineContext().isActive) {
            try {
                execution.observe(connectionId).collect { samples ->
                    samples.forEach { qualities[it.key] = it.quality }
                    val bad = qualities.entries.firstOrNull { it.value != "OK" }
                    if (bad == null) failures = 0
                    store.append(view, connectionId, samples, Instant.now(), if (bad == null) 0 else 1,
                        bad?.let { "点位 ${it.key} 状态：${it.value}" })
                }
            } catch (error: CancellationException) { throw error }
            catch (error: Exception) {
                logger.warn("设备消息采集订阅中断，错误类型 {}", error.javaClass.simpleName)
                failures = (failures + 1).coerceAtMost(6)
            }
            delay(minOf(60_000, 1000L shl failures))
        }
    }
}
