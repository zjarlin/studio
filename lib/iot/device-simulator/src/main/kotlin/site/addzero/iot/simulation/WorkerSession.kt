package site.addzero.iot.simulation

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

internal class WorkerSession(
    private val process: Process,
    private val options: SimulatorRuntimeOptions,
    private val mapper: ObjectMapper,
) : SimulatedDevice {
    private val input = process.inputStream.bufferedReader()
    private val output = process.outputStream.bufferedWriter()
    private val executor = Executors.newVirtualThreadPerTaskExecutor()
    private val mutex = Mutex()
    override lateinit var connectionString: String
        private set
    override val isRunning: Boolean get() = process.isAlive

    suspend fun initialize(configuration: SimulationConfiguration) {
        val response = exchange(configuration, options.startupTimeoutMillis)
        connectionString = response["connectionString"].stringValue()
    }

    override suspend fun update(values: Map<String, Any>) = mutex.withLock {
        check(isRunning) { "模拟器未运行" }
        try {
            exchange(mapOf("operation" to "update", "values" to values), options.commandTimeoutMillis)
            Unit
        } catch (error: IllegalArgumentException) {
            throw error
        } catch (error: Throwable) {
            terminate()
            throw error
        }
    }

    override suspend fun emit(identifier: String, fields: Map<String, Any>) = mutex.withLock {
        check(isRunning) { "模拟器未运行" }
        try {
            exchange(mapOf("operation" to "event", "identifier" to identifier, "fields" to fields), options.commandTimeoutMillis)
            Unit
        } catch (error: IllegalArgumentException) {
            throw error
        } catch (error: Throwable) {
            terminate()
            throw error
        }
    }

    override suspend fun snapshot(): Map<String, Any> = mutex.withLock {
        check(isRunning) { "模拟器未运行" }
        val response = exchange(mapOf("operation" to "snapshot"), options.commandTimeoutMillis)
        response["values"].properties().associate { it.key to mapper.convertValue(it.value, Any::class.java) }
    }

    private suspend fun exchange(message: Any, timeoutMillis: Long): JsonNode = withContext(Dispatchers.IO) {
        output.write(mapper.writeValueAsString(message))
        output.newLine()
        output.flush()
        val pending = executor.submit<String?> { input.readLine() }
        val line = try {
            runInterruptible { pending.get(timeoutMillis, TimeUnit.MILLISECONDS) }
        } finally {
            if (!pending.isDone) pending.cancel(true)
        }
        check(!line.isNullOrBlank()) { "模拟引擎意外退出，请检查运行环境和协议依赖" }
        val response = mapper.readTree(line)
        require(response["ok"]?.booleanValue() == true) { response["error"]?.stringValue() ?: "模拟操作失败" }
        response
    }

    override suspend fun stop() = withContext(Dispatchers.IO + NonCancellable) {
        mutex.withLock {
            if (isRunning) {
                runCatching {
                    output.write("{\"operation\":\"stop\"}\n")
                    output.flush()
                }
                if (!process.waitFor(3, TimeUnit.SECONDS)) process.destroy()
            }
            terminate()
        }
    }

    internal fun terminate() {
        if (process.isAlive) process.destroyForcibly()
        process.waitFor(3, TimeUnit.SECONDS)
        runCatching { input.close() }
        runCatching { output.close() }
        executor.shutdownNow()
    }
}
