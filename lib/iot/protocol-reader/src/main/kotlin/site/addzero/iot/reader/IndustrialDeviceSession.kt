package site.addzero.iot.reader

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.apache.plc4x.java.api.PlcConnection
import org.apache.plc4x.java.api.types.PlcResponseCode
import site.addzero.iot.device.*
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.ExecutionException

internal class IndustrialDeviceSession(
    private val connection: PlcConnection,
    private val timeoutMillis: Long,
) : DeviceSession {
    private val mutex = Mutex()
    @Volatile private var closed = false
    override val capabilities: Set<DeviceOperation> = buildSet {
        if (connection.metadata.isReadSupported) addAll(setOf(DeviceOperation.READ, DeviceOperation.OBSERVE))
        if (connection.metadata.isWriteSupported) add(DeviceOperation.WRITE)
    }

    override suspend fun read(addresses: List<DeviceAddress>): List<DeviceReading> = locked(DeviceOperation.READ) {
        require(addresses.isNotEmpty() && addresses.size <= 500) { "读取点位须为 1 至 500 个" }
        require(addresses.map { it.key }.distinct().size == addresses.size) { "属性标识不能重复" }
        val builder = connection.readRequestBuilder()
        addresses.forEach { builder.addTagAddress(it.key, it.address) }
        val response = await(builder.build().execute())
        addresses.map { address ->
            val quality = response.getResponseCode(address.key)
            DeviceReading(address.key, if (quality == PlcResponseCode.OK) response.getPlcValue(address.key)?.neutralValue() else null,
                quality.name, error = if (quality == PlcResponseCode.OK) null else "设备返回 ${quality.name}")
        }
    }

    override suspend fun write(values: List<DeviceWrite>): List<DeviceWriteResult> = locked(DeviceOperation.WRITE) {
        require(values.isNotEmpty() && values.size <= 500) { "写入点位须为 1 至 500 个" }
        require(values.map { it.key }.distinct().size == values.size) { "属性标识不能重复" }
        val builder = connection.writeRequestBuilder()
        values.forEach { value ->
            val raw = value.value
            val items = if (raw is List<*>) raw.toTypedArray() else arrayOf(raw)
            builder.addTagAddress(value.key, value.address, *items)
        }
        val response = try {
            await(builder.build().execute())
        } catch (error: TimeoutException) {
            return@locked values.map { DeviceWriteResult(it.key, "UNKNOWN", "写入响应超时，结果不确定，请回读确认；禁止自动重试") }
        } catch (error: ExecutionException) {
            if (generateSequence<Throwable>(error) { it.cause }.none { it is TimeoutException }) throw error
            return@locked values.map { DeviceWriteResult(it.key, "UNKNOWN", "驱动未收到写入确认，请回读确认；禁止自动重试") }
        }
        values.map { value ->
            val quality = response.getResponseCode(value.key)
            DeviceWriteResult(value.key, quality.name, if (quality == PlcResponseCode.OK) null else "设备返回 ${quality.name}")
        }
    }

    override suspend fun invoke(action: DeviceInvocation): DeviceInvocationResult =
        throw UnsupportedOperationException("此驱动不提供原生方法调用，可配置显式写入动作")

    override fun observe(addresses: List<DeviceAddress>, intervalMillis: Long): Flow<DeviceObservation> = flow {
        require(intervalMillis in 100..86_400_000) { "观察周期不合法" }
        var previous = emptyMap<String, DeviceReading>()
        var initial = true
        while (currentCoroutineContext().isActive && !closed) {
            val values = read(addresses)
            values.filter { previous[it.key]?.let { old -> old.value == it.value && old.quality == it.quality } != true }
                .forEach { emit(DeviceObservation(it.key, it.value, it.quality, ObservationSource.POLLING, it.sourceTimeMillis, initial)) }
            previous = values.associateBy { it.key }
            initial = false
            delay(intervalMillis)
        }
    }

    override fun events(subscription: DeviceEventSubscription): Flow<DeviceObservation> =
        throw UnsupportedOperationException("此驱动不提供原生事件订阅")

    override suspend fun close() = withContext(Dispatchers.IO) {
        mutex.withLock {
            if (!closed) {
                closed = true
                connection.close()
            }
        }
    }

    private suspend fun <T> locked(operation: DeviceOperation, block: suspend () -> T): T = withContext(Dispatchers.IO) {
        mutex.withLock {
            check(!closed) { "设备会话已关闭" }
            check(connection.isConnected) { "设备连接已断开，请重新建立会话" }
            require(operation in capabilities) { "设备连接不支持 $operation" }
            block()
        }
    }

    private suspend fun <T> await(future: CompletableFuture<out T>): T = try {
        runInterruptible { future.get(timeoutMillis, TimeUnit.MILLISECONDS) }
    } finally {
        if (!future.isDone) future.cancel(true)
    }
}
