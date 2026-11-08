package site.addzero.biz.iot.assembly

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.withContext
import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import site.addzero.biz.iot.ingestion.InboundIngestionService
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.device.StreamingDeviceSession
import site.addzero.iot.runtime.DeviceConnections
import site.addzero.iot.runtime.DevicePushRuntime
import site.addzero.iot.runtime.DeviceSessionRegistry
import site.addzero.platform.persistence.DatabaseLock

/**
 * 常驻消费推送/订阅型连接（当前为 MQTT 原始帧）。
 *
 * 与轮询采集解耦：即使 `IOT_COLLECTION_ENABLED=false`，只要存在启用的推送连接绑定就会运行，
 * 不会因此打开不必要的 PLC 轮询。
 */
@Single
class PushIngestionRuntime(
    private val database: AssemblyDatabase,
    private val sessions: DeviceSessionRegistry,
    private val ingestion: InboundIngestionService,
    private val lock: DatabaseLock,
) : DevicePushRuntime {
    private val logger = LoggerFactory.getLogger(javaClass)
    private data class RunningPush(val fingerprint: String, val job: Job)

    override suspend fun run() = withContext(Dispatchers.IO) {
        lock.tryExecute("iot.push-ingestion.runtime") {
            val connections = sessions.lease()
            val jobs = mutableMapOf<Long, RunningPush>()
            try {
                supervisorScope {
                    while (isActive) {
                        reconcile(this, connections, jobs, pushBindings())
                        delay(1000)
                    }
                }
            } finally {
                jobs.values.forEach { it.job.cancel() }
                connections.close()
            }
        }
        Unit
    }

    private fun pushBindings(): List<PushConnectionBinding> = database.read { connection ->
        // JSON 数组判定按方言生成：PostgreSQL 用 jsonb_typeof，SQLite 用 json_type。
        val topicsArray = connection.jsonArrayPredicate("b.configuration->'subscribeTopics'")
        connection.rows("""
            SELECT b.id,b.configuration
            FROM iot_driver_binding b
            JOIN iot_device d ON d.id=b.owner_node_id
            WHERE b.deleted=0 AND b.status=1 AND d.deleted=0
              AND b.configuration->>'transport'='MQTT'
              AND b.configuration->>'endpoint' LIKE 'mqtt:%'
              AND $topicsArray
            ORDER BY b.id
        """.trimIndent()) { row ->
            val configuration = database.mapper.readTree(row.getString("configuration"))
            PushConnectionBinding(
                id = row.getLong("id"),
                connectionString = configuration["endpoint"]?.stringValue().orEmpty(),
                topics = configuration["subscribeTopics"]?.mapNotNull { it.stringValue()?.trim()?.takeIf(String::isNotEmpty) }.orEmpty(),
                fingerprint = configuration.toString(),
            )
        }.filter { it.connectionString.isNotBlank() && it.topics.isNotEmpty() }
    }

    private suspend fun reconcile(
        scope: CoroutineScope,
        connections: DeviceConnections,
        jobs: MutableMap<Long, RunningPush>,
        bindings: List<PushConnectionBinding>,
    ) {
        val wanted = bindings.associateBy(PushConnectionBinding::id)
        jobs.keys.toList().filter { id -> wanted[id]?.fingerprint != jobs[id]?.fingerprint }
            .forEach { id -> jobs.remove(id)?.job?.cancel() }
        wanted.values.filter { binding -> binding.id !in jobs }.forEach { binding ->
            jobs[binding.id] = RunningPush(binding.fingerprint, scope.launch { consume(binding, connections) })
        }
        connections.retain(wanted.values.map { DeviceConnection(it.connectionString, "mqtt", 15_000) }.toSet())
    }

    private suspend fun consume(binding: PushConnectionBinding, connections: DeviceConnections) {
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
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                connections.invalidate(connection)
                failures = (failures + 1).coerceAtMost(6)
                logger.warn("MQTT 接入订阅中断，连接 {}，错误类型 {}", binding.id, error.javaClass.simpleName)
            }
            delay(minOf(60_000L, 1_000L shl failures))
        }
    }
}

internal data class PushConnectionBinding(
    val id: Long,
    val connectionString: String,
    val topics: List<String>,
    val fingerprint: String,
)
