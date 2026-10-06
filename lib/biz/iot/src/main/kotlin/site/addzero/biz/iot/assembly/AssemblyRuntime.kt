package site.addzero.biz.iot.assembly

import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.StreamingDeviceSession
import site.addzero.iot.runtime.DeviceConnections
import site.addzero.iot.runtime.DeviceCollectionRuntime
import site.addzero.iot.runtime.DeviceExecutions
import site.addzero.biz.iot.ingestion.InboundIngestionRequest
import site.addzero.biz.iot.ingestion.InboundIngestionService
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.persistence.DatabaseLock
import java.time.Instant

/** One database advisory lock elects the collector; configuration rows fence late samples. */
@Single
class AssemblyRuntime(
    private val reader: AssemblyReader,
    private val store: TelemetryStore,
    private val client: DeviceClient,
    private val ingestion: InboundIngestionService,
    private val context: CallContextProvider,
    private val lock: DatabaseLock,
) : DeviceCollectionRuntime {
    private val permits = Semaphore(8)
    private val logger = LoggerFactory.getLogger(javaClass)
    private data class Running(val revision: String, val job: Job, val connections: Set<DeviceConnection>)
    private data class RunningPush(val fingerprint: String, val job: Job)

    override suspend fun run() = withContext(Dispatchers.IO) {
        lock.tryExecute("iot.assembly.runtime") {
            val connections = DeviceConnections(client)
            val pushConnections = DeviceConnections(client)
            val pushJobs = mutableMapOf<Long, RunningPush>()
            try {
                supervisorScope {
                    val jobs = mutableMapOf<String, Running>()
                    while (isActive) {
                        val active = store.active()
                        val wanted = active.associate { it.nodeId.toString() to it.revision }
                        jobs.keys.toList().filter { jobs.getValue(it).revision != wanted[it] || !jobs.getValue(it).job.isActive }.forEach {
                            jobs.remove(it)?.job?.cancelAndJoin()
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
                            jobs[asset.nodeId.toString()] = Running(asset.revision, job, settings)
                        }
                        connections.retain(jobs.values.flatMap { it.connections }.toSet())
                        reconcilePushSubscriptions(this, pushConnections, pushJobs, store.pushBindings())
                        delay(1000)
                    }
                }
            } finally {
                pushJobs.values.forEach { it.job.cancel() }
                pushConnections.close()
                connections.close()
            }
        }
        Unit
    }

    private suspend fun reconcilePushSubscriptions(
        scope: CoroutineScope,
        connections: DeviceConnections,
        jobs: MutableMap<Long, RunningPush>,
        bindings: List<PushConnectionBinding>,
    ) {
        val wanted = bindings.associateBy(PushConnectionBinding::id)
        jobs.keys.toList().filter { id -> wanted[id]?.fingerprint != jobs[id]?.fingerprint }
            .forEach { id -> jobs.remove(id)?.job?.cancelAndJoin() }
        wanted.values.filter { binding -> binding.id !in jobs }.forEach { binding ->
            jobs[binding.id] = RunningPush(binding.fingerprint, scope.launch { consumePush(binding, connections) })
        }
        connections.retain(wanted.values.map { DeviceConnection(it.connectionString, "mqtt", 15_000) }.toSet())
    }

    private suspend fun consumePush(binding: PushConnectionBinding, connections: DeviceConnections) {
        var failures = 0
        val connection = DeviceConnection(binding.connectionString, "mqtt", 15_000)
        while (currentCoroutineContext().isActive) {
            try {
                val session = connections.session(connection)
                val streaming = session as? StreamingDeviceSession
                    ?: throw IllegalStateException("MQTT 会话不支持原始帧订阅")
                streaming.frames(binding.topics).collect { frame ->
                    try {
                        ingestion.ingestConnection(binding.id, frame.channel, frame.payload.decodeToString(), attributes = frame.attributes)
                    } catch (error: Exception) {
                        logger.warn("MQTT 报文处理失败，连接 {}，错误类型 {}", binding.id, error.javaClass.simpleName)
                    }
                }
                failures = 0
            } catch (error: CancellationException) { throw error }
            catch (error: Exception) {
                connections.invalidate(connection)
                failures = (failures + 1).coerceAtMost(6)
                logger.warn("MQTT 接入订阅中断，连接 {}，错误类型 {}", binding.id, error.javaClass.simpleName)
            }
            delay(minOf(60_000L, 1_000L shl failures))
        }
    }

    private suspend fun collect(view: AssemblyView, connections: DeviceConnections): Unit = supervisorScope {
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
                val descriptor = client.protocols().firstOrNull { it.driverId == target.driverId }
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
                        failures = if (samples.all { it.quality == "OK" }) 0 else (failures + 1).coerceAtMost(20)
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

internal data class PushConnectionBinding(
    val id: Long,
    val connectionString: String,
    val topics: List<String>,
    val fingerprint: String,
)
