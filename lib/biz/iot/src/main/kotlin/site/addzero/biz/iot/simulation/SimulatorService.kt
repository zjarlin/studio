package site.addzero.biz.iot.simulation

import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.koin.core.annotation.Single
import site.addzero.iot.device.*
import site.addzero.iot.simulation.*

@Single
class SimulatorService(private val engine: DeviceSimulator, private val client: DeviceClient, private val store: SimulatorStore) : SimulationRuntimeMaintenance {
    private data class Running(val id: Long, val runId: String, val configuration: SimulationConfiguration, val device: SimulatedDevice)
    private val running = mutableMapOf<Long, Running>()
    private val mutex = Mutex()
    fun protocols(): List<SimulationProtocol> {
        val clients = client.protocols()
        return engine.protocols().map { protocol ->
            protocol.copy(clientDriverIds = clients.filter { it.code == protocol.code }.map { it.driverId })
        }
    }
    fun configuration(id: Long) = store.configuration(id)
    suspend fun save(id: Long, input: SimulatorConfigurationInput) = mutex.withLock {
        val prepared = engine.prepare(input.configuration)
        client.validate(DeviceConnection(exampleConnection(prepared)), prepared.points.map { DeviceAddress(it.identifier, it.address) })
        store.save(id, input.copy(configuration = prepared), engine.protocols().single { it.code == prepared.protocol }.name + " 模拟器")
    }
    suspend fun start(id: Long): SimulatorRuntimeStatus = mutex.withLock {
        val saved = store.configuration(id)
        running[id]?.let { if (it.device.isRunning) return@withLock status(it) else stopRunning(id) }
        require(running.size < 16) { "最多同时运行 16 个模拟器" }
        val config = requireNotNull(saved.configuration) { "请先保存协议和点位配置" }
        val effective = if (config.transport == "serial" && config.serial.mode == "virtual")
            config.copy(serial = config.serial.copy(virtualPortKey = "simulator-$id")) else config
        val device = engine.start(effective)
        var persistedRunId: String? = null
        try {
            val runId = store.start(id, saved.revision, config, device.connectionString)
            persistedRunId = runId
            val session = Running(id, runId, config, device)
            running[id] = session
            store.record(runId, "START", mapOf("connectionString" to device.connectionString))
            status(session)
        } catch (error: Throwable) {
            running.remove(id)
            withContext(NonCancellable) {
                try { device.stop() } finally { persistedRunId?.let { store.stop(it) } }
            }
            throw error
        }
    }
    suspend fun status(id: Long): SimulatorRuntimeStatus = mutex.withLock {
        store.configuration(id)
        val current = running[id]
        if (current != null && !current.device.isRunning) stopRunning(id)
        running[id]?.let { status(it) } ?: SimulatorRuntimeStatus(id.toString(), "STOPPED")
    }
    suspend fun stop(id: Long): SimulatorRuntimeStatus = mutex.withLock {
        store.configuration(id)
        stopRunning(id)
        SimulatorRuntimeStatus(id.toString(), "STOPPED")
    }
    suspend fun update(id: Long, values: Map<String, Any>): SimulatorRuntimeStatus = mutex.withLock {
        val current = requireRunning(id)
        current.device.update(values)
        store.record(current.runId, "SERVER_UPDATE", values)
        status(current)
    }
    suspend fun read(id: Long): List<DeviceReading> = mutex.withLock {
        val current = requireRunning(id)
        val result = withClient(current) { it.read(current.configuration.points.map { p -> DeviceAddress(p.identifier, p.address) }) }
        store.record(current.runId, "CLIENT_READ", result)
        result
    }
    suspend fun write(id: Long, values: Map<String, Any>): List<DeviceWriteResult> = mutex.withLock {
        val current = requireRunning(id)
        require(values.isNotEmpty()) { "请选择写入点位" }
        val writes = values.map { (key, value) ->
            val point = requireNotNull(current.configuration.points.find { it.identifier == key }) { "点位不存在" }
            require(point.writable) { "点位 ${point.name} 不允许客户端写入" }
            DeviceWrite(key, point.writeAddress ?: point.address, value)
        }
        val result = withClient(current) { it.write(writes) }
        store.record(current.runId, "CLIENT_WRITE", mapOf("values" to values, "result" to result))
        result
    }
    suspend fun invoke(id: Long, input: SimulatorMethodInput): DeviceInvocationResult = mutex.withLock {
        val current = requireRunning(id)
        val action = requireNotNull(current.configuration.actions.find { it.identifier == input.identifier }) { "方法未声明" }
        val result = withClient(current) { it.invoke(DeviceInvocation(action.objectAddress, action.methodAddress, input.arguments)) }
        store.record(current.runId, "CLIENT_INVOKE", result)
        result
    }
    suspend fun emit(id: Long, input: SimulatorEventInput): SimulatorRuntimeStatus = mutex.withLock {
        val current = requireRunning(id)
        current.device.emit(input.identifier, input.fields)
        store.record(current.runId, "SERVER_EVENT", input)
        status(current)
    }
    override suspend fun reap() = mutex.withLock {
        running.filterValues { !it.device.isRunning || store.deleted(it.id) }.keys.toList().forEach { stopRunning(it) }
        store.heartbeat()
    }
    override suspend fun shutdown() = withContext(NonCancellable) { mutex.withLock { running.keys.toList().forEach { stopRunning(it) } } }
    private fun requireRunning(id: Long): Running {
        store.configuration(id)
        return requireNotNull(running[id]?.takeIf { it.device.isRunning }) { "请先启动模拟器" }
    }
    private suspend fun status(current: Running) = SimulatorRuntimeStatus(current.id.toString(), "RUNNING", current.runId, current.device.connectionString, current.device.snapshot())
    private suspend fun <T> withClient(current: Running, action: suspend (DeviceSession) -> T): T {
        val session = client.connect(DeviceConnection(current.device.connectionString, timeoutMillis = 15000))
        try { return action(session) } finally { withContext(NonCancellable) { session.close() } }
    }
    private suspend fun stopRunning(id: Long) = withContext(NonCancellable) {
        running.remove(id)?.let { current ->
            try { current.device.stop() } finally {
                store.stop(current.runId)
                store.record(current.runId, "STOP", emptyMap<String, Any>())
            }
        }
        Unit
    }
    private fun exampleConnection(config: SimulationConfiguration): String = if (config.transport == "serial")
        "${config.protocol}:serial:///dev/ttySIM?default-unit-identifier=${config.unitId}"
    else when (config.protocol) {
        "mqtt" -> "mqtt:tcp://127.0.0.1:1883"
        "s7" -> "s7:cotp://127.0.0.1:102?remote-rack=0&remote-slot=1"
        "opcua" -> "opcua:tcp://127.0.0.1:4840/simulator?discovery=false"
        else -> "${config.protocol}:tcp://127.0.0.1:502?default-unit-identifier=${config.unitId}"
    }
}
